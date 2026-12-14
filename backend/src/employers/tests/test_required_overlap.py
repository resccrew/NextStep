import pytest

from employers.services.matching import filter_candidates, passes_filter
from employers.tests.factories import LinkedJobFactory, UserProfileFactory

pytestmark = pytest.mark.django_db


def ids(job):
    return set(filter_candidates(job).values_list('pk', flat=True))


def test_candidate_without_any_required_skill_is_excluded():
    job = LinkedJobFactory(required_skills=['Python', 'Django'])
    stranger = UserProfileFactory(skills=['Java', 'Spring'])
    assert stranger.pk not in ids(job)
    assert not passes_filter(job, stranger)


def test_candidate_with_one_required_skill_is_kept():
    job = LinkedJobFactory(required_skills=['Python', 'Django'])
    partial = UserProfileFactory(skills=['Python', 'Java'])
    assert partial.pk in ids(job)
    assert passes_filter(job, partial)


def test_candidate_without_skills_is_excluded():
    job = LinkedJobFactory(required_skills=['Python'])
    empty = UserProfileFactory(skills=[])
    assert empty.pk not in ids(job)
    assert not passes_filter(job, empty)


def test_skill_overlap_uses_synonyms():
    job = LinkedJobFactory(required_skills=['JavaScript'])
    profile = UserProfileFactory(skills=['js'])
    assert profile.pk in ids(job)


def test_job_without_required_skills_and_tags_keeps_everyone():
    job = LinkedJobFactory(required_skills=[], tags=[])
    profile = UserProfileFactory(skills=['Java'])
    assert profile.pk in ids(job)
    assert passes_filter(job, profile)
