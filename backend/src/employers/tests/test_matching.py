import pytest

from employers.services import matching
from employers.services.matching import filter_candidates, recompute_matches, score_candidate
from employers.models import CandidateMatch
from employers.tests.factories import LinkedJobFactory, UserProfileFactory

pytestmark = pytest.mark.django_db


def ids(job):
    return set(filter_candidates(job).values_list('pk', flat=True))


def test_filter_only_visible_profiles():
    job = LinkedJobFactory()
    visible = UserProfileFactory(visible_to_employers=True)
    UserProfileFactory(visible_to_employers=False)
    assert ids(job) == {visible.pk}


def test_filter_skips_inactive_users():
    job = LinkedJobFactory()
    profile = UserProfileFactory()
    profile.user.is_active = False
    profile.user.save()
    assert ids(job) == set()


@pytest.mark.parametrize('level,allowed', [
    ('junior', {'junior', 'middle'}),
    ('middle', {'junior', 'middle', 'senior'}),
    ('senior', {'middle', 'senior', 'lead'}),
    ('lead', {'senior', 'lead'}),
])
def test_filter_level_within_one_step(level, allowed):
    job = LinkedJobFactory(experience_level=level)
    profiles = {lvl: UserProfileFactory(experience=lvl) for lvl in matching.LEVELS}
    assert ids(job) == {profiles[lvl].pk for lvl in allowed}


@pytest.mark.parametrize('level', ['any', ''])
def test_filter_level_skipped_when_job_level_unspecified(level):
    job = LinkedJobFactory(experience_level=level)
    a = UserProfileFactory(experience='junior')
    b = UserProfileFactory(experience='')
    c = UserProfileFactory(experience=None)
    assert ids(job) == {a.pk, b.pk, c.pk}


def test_filter_level_rejects_empty_experience_when_job_level_set():
    job = LinkedJobFactory(experience_level='middle')
    UserProfileFactory(experience=None)
    UserProfileFactory(experience='')
    assert ids(job) == set()


def test_filter_format_intersection():
    job = LinkedJobFactory(work_mode='Remote')
    ok = UserProfileFactory(formats=['hybrid', 'REMOTE'])
    UserProfileFactory(formats=['office'])
    UserProfileFactory(formats=[])
    assert ids(job) == {ok.pk}


def test_filter_format_skipped_when_job_work_mode_empty():
    job = LinkedJobFactory(work_mode='')
    a = UserProfileFactory(formats=['office'])
    b = UserProfileFactory(formats=[])
    assert ids(job) == {a.pk, b.pk}


def test_filter_salary_boundary_is_twenty_percent():
    job = LinkedJobFactory(salary_max=10000)
    at_limit = UserProfileFactory(salary=12000)
    over = UserProfileFactory(salary=12001)
    unknown = UserProfileFactory(salary=None)
    assert ids(job) == {at_limit.pk, unknown.pk}
    assert over.pk not in ids(job)


def test_filter_salary_skipped_without_job_range():
    job = LinkedJobFactory(salary_max=None)
    rich = UserProfileFactory(salary=999999)
    assert ids(job) == {rich.pk}


def make_job(**kw):
    defaults = dict(required_skills=['Python', 'Django'], nice_skills=['Docker'], experience_level='middle',
                    work_mode='remote', salary_max=15000)
    defaults.update(kw)
    return LinkedJobFactory(**defaults)


def make_profile(**kw):
    defaults = dict(skills=['Python', 'Django', 'Docker'], experience='middle', salary=12000, formats=['remote'])
    defaults.update(kw)
    return UserProfileFactory(**defaults)


def test_score_perfect_candidate_without_verified_skills():
    result = score_candidate(make_job(), make_profile())
    assert result['total'] == 90
    assert result['components'] == {
        'required_skills': 45.0, 'nice_skills': 15.0, 'level': 15.0,
        'salary': 10.0, 'format': 5.0, 'verified_skills': 0.0,
    }
    assert result['missing_skills'] == []


def test_score_components_weights():
    job = make_job()
    result = score_candidate(job, make_profile(skills=['python', 'Rust'], experience='senior', salary=16000))
    c = result['components']
    assert c['required_skills'] == 22.5
    assert c['nice_skills'] == 0.0
    assert c['level'] == 7.5
    assert c['salary'] == 5.0
    assert result['matched_skills'] == ['Python']
    assert result['missing_skills'] == ['Django']


def test_score_never_exceeds_100(monkeypatch):
    monkeypatch.setattr(matching, 'get_verified_skills', lambda p: {'Python': {'grade': 'A', 'score': 99},
                                                                    'Django': {'grade': 'A', 'score': 95}})
    result = score_candidate(make_job(), make_profile())
    assert result['total'] == 100
    assert sum(result['components'].values()) <= 100


def test_score_falls_back_to_tags_when_no_required_skills():
    job = make_job(required_skills=[], nice_skills=[], tags=['ReactJS', 'TypeScript'])
    result = score_candidate(job, make_profile(skills=['React']))
    assert result['components']['required_skills'] == 22.5
    assert result['missing_skills'] == ['TypeScript']


def test_score_synonyms_match():
    job = make_job(required_skills=['Node.js'], nice_skills=[])
    result = score_candidate(job, make_profile(skills=['node']))
    assert result['components']['required_skills'] == 45.0


def test_score_verified_bonus_ranks_candidate_higher(monkeypatch):
    job = make_job()
    plain = make_profile()
    proven = make_profile()
    monkeypatch.setattr(
        matching, 'get_verified_skills',
        lambda p: {'Python': {'grade': 'A', 'score': 90}} if p.pk == proven.pk else {},
    )
    assert score_candidate(job, proven)['total'] > score_candidate(job, plain)['total']
    assert score_candidate(job, proven)['components']['verified_skills'] == 5.0


def test_certificate_grade_is_none_without_skillproof():
    assert matching.best_certificate_grade(make_profile()) is None


def test_recompute_matches_saves_and_removes_stale():
    job = make_job()
    keep = make_profile()
    gone = make_profile()
    recompute_matches(job)
    assert set(CandidateMatch.objects.filter(job=job).values_list('profile_id', flat=True)) == {keep.pk, gone.pk}

    gone.visible_to_employers = False
    gone.save()
    recompute_matches(job)
    assert list(CandidateMatch.objects.filter(job=job).values_list('profile_id', flat=True)) == [keep.pk]


def test_recompute_matches_has_polish_summary():
    job = make_job()
    make_profile(skills=['Python'])
    recompute_matches(job)
    match = CandidateMatch.objects.get(job=job)
    assert match.ai_summary == 'Spełnia 1 z 2 wymaganych umiejętności; brak: Django.'


# --- iteration 2: review fixes ------------------------------------------------

@pytest.mark.parametrize('currency', ['EUR', 'USD'])
def test_foreign_currency_job_skips_salary_filter_and_scores_neutral(currency):
    job = make_job(salary_max=1000, salary_currency=currency)
    rich = make_profile(salary=50000)
    assert rich.pk in ids(job)
    assert score_candidate(job, rich)['components']['salary'] == 5.0


def test_pln_and_unspecified_currency_still_filter():
    for currency in ('PLN', ''):
        job = make_job(salary_max=10000, salary_currency=currency)
        rich = make_profile(salary=12001)
        assert rich.pk not in ids(job)
        rich.delete()


@pytest.mark.parametrize('job_kw,profile_kw', [
    ({'experience_level': 'senior'}, {'experience': 'junior'}),
    ({'experience_level': 'senior'}, {'experience': 'middle'}),
    ({'experience_level': 'any'}, {'experience': None}),
    ({'salary_max': 10000}, {'salary': 12000}),
    ({'salary_max': 10000}, {'salary': 12001}),
    ({'salary_max': 10000}, {'salary': None}),
    ({'salary_max': 10000, 'salary_currency': 'EUR'}, {'salary': 99999}),
    ({'work_mode': 'office'}, {'formats': ['remote']}),
    ({'work_mode': ''}, {'formats': []}),
    ({}, {'visible_to_employers': False}),
])
def test_passes_filter_matches_filter_candidates(job_kw, profile_kw):
    job = make_job(**job_kw)
    profile = make_profile(**profile_kw)
    assert matching.passes_filter(job, profile) == (profile.pk in ids(job))


def test_passes_filter_rejects_inactive_user():
    profile = make_profile()
    profile.user.is_active = False
    assert matching.passes_filter(make_job(), profile) is False


def _query_count(func):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext
    with CaptureQueriesContext(connection) as ctx:
        func()
    return len(ctx)


def test_recompute_matches_query_count_is_constant(django_assert_num_queries):
    job = make_job()
    for _ in range(2):
        make_profile()
    recompute_matches(job)
    baseline = _query_count(lambda: recompute_matches(job))
    for _ in range(10):
        make_profile()
    recompute_matches(job)
    with django_assert_num_queries(baseline):
        recompute_matches(job)


def test_recompute_matches_first_run_query_count_is_constant(django_assert_num_queries):
    job_a, job_b = make_job(), make_job()
    for _ in range(2):
        make_profile()
    baseline = _query_count(lambda: recompute_matches(job_a))
    for _ in range(10):
        make_profile()
    with django_assert_num_queries(baseline):
        recompute_matches(job_b)


def test_recompute_profile_matches_query_count_is_constant(django_assert_num_queries):
    profile = make_profile()
    for _ in range(2):
        make_job()
    matching.recompute_profile_matches(profile)
    baseline = _query_count(lambda: matching.recompute_profile_matches(profile))
    for _ in range(8):
        make_job()
    matching.recompute_profile_matches(profile)
    with django_assert_num_queries(baseline):
        matching.recompute_profile_matches(profile)


def test_recompute_profile_matches_removes_non_passing_and_unprotected():
    job = make_job()
    profile = make_profile()
    recompute_matches(job)
    profile.formats = ['office']
    profile.save()
    matching.recompute_profile_matches(profile)
    assert not CandidateMatch.objects.filter(job=job).exists()


def test_recompute_keeps_ai_fields():
    from django.utils import timezone
    job = make_job()
    profile = make_profile()
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    stamp = timezone.now()
    CandidateMatch.objects.filter(pk=match.pk).update(ai_adjustment=4, ai_summary='AI text',
                                                      ai_computed_at=stamp, score=1)
    recompute_matches(job)
    match.refresh_from_db()
    assert (match.ai_adjustment, match.ai_summary, match.ai_computed_at) == (4, 'AI text', stamp)
    assert match.score == 90


def test_job_matches_computed_at_set():
    job = make_job()
    assert job.matches_computed_at is None
    recompute_matches(job)
    job.refresh_from_db()
    assert job.matches_computed_at is not None
