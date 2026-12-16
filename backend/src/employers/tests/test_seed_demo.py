import io
import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError

from employers.management.commands import seed_demo
from employers.models import CandidateMatch, EmployerProfile, Invitation
from jobs.models import Job
from users.models import UserProfile

pytestmark = pytest.mark.django_db


def run(settings):
    settings.DEBUG = True
    call_command('seed_demo', stdout=io.StringIO())


def snapshot():
    return {
        'users': get_user_model().objects.count(),
        'profiles': UserProfile.objects.count(),
        'jobs': Job.objects.count(),
        'employers': EmployerProfile.objects.count(),
        'matches': CandidateMatch.objects.count(),
        'invitations': Invitation.objects.count(),
    }


def test_seed_creates_expected_data(settings):
    run(settings)
    data = snapshot()
    assert data['profiles'] == 12
    assert data['employers'] == 2
    assert EmployerProfile.objects.get(user__email=seed_demo.EMPLOYER_EMAIL).status == 'verified'
    assert EmployerProfile.objects.get(user__email=seed_demo.PENDING_EMAIL).status == 'pending'
    assert Job.objects.filter(employer__isnull=False).count() == 2
    assert UserProfile.objects.filter(visible_to_employers=False).count() == 3
    assert data['matches'] > 0
    assert data['invitations'] == 1
    assert Job.objects.exclude(company__name='Acme Software').count() >= 4


def test_seed_is_idempotent(settings):
    run(settings)
    first = snapshot()
    run(settings)
    assert snapshot() == first


def test_seed_refuses_when_debug_false(settings):
    settings.DEBUG = False
    with pytest.raises(CommandError):
        call_command('seed_demo')
    assert UserProfile.objects.count() == 0


def test_seed_does_not_print_password(settings, capsys):
    settings.DEBUG = True
    call_command('seed_demo')
    assert seed_demo.DEMO_PASSWORD not in capsys.readouterr().out


def test_seeded_accounts_can_log_in(settings, client):
    from django.urls import reverse
    run(settings)
    resp = client.post(reverse('login'), {'email': seed_demo.EMPLOYER_EMAIL, 'password': seed_demo.DEMO_PASSWORD})
    assert resp.status_code == 200
    assert resp.json()['user']['account_type'] == 'employer'


def test_seed_creates_recruiters_and_open_to_offers(settings, client):
    from django.urls import reverse
    from recruiting.models import RecruiterProfile
    run(settings)
    run(settings)  # idempotent for recruiters too
    assert RecruiterProfile.objects.filter(kind='company', email_verified=True).count() == 1
    assert RecruiterProfile.objects.filter(kind='independent').count() == 1
    assert UserProfile.objects.filter(open_to_offers=True).count() == 9
    resp = client.post(reverse('login'), {'email': seed_demo.RECRUITER_EMAIL, 'password': seed_demo.DEMO_PASSWORD})
    assert resp.status_code == 200
    assert resp.json()['user']['recruiter']['company_name'] == 'Acme Software'
    from recruiting.models import Application
    own = Job.objects.get(posted_by__email=seed_demo.RECRUITER_EMAIL)
    assert own.is_active and own.source.name == 'NextStep'
    assert Application.objects.filter(job=own, candidate__email=seed_demo.CANDIDATE_LOGIN_EMAIL).count() == 1
    from chat.models import Message
    from recruiting.models import Offer
    offer = Offer.objects.get(recruiter__email=seed_demo.INDIE_RECRUITER_EMAIL)
    assert offer.candidate.email == seed_demo.CANDIDATE_LOGIN_EMAIL and offer.status == 'sent'
    assert Message.objects.filter(conversation=offer.conversation).count() == 1  # not re-sent on the 2nd run


def test_seed_keeps_existing_account_with_taken_username(settings, client):
    """A real superuser called "admin" with another e-mail must survive seeding untouched."""
    from django.urls import reverse
    User = get_user_model()
    own = User.objects.create_user(username='admin', email='owner@example.com', password='own-pass-123')
    run(settings)
    own.refresh_from_db()
    assert own.email == 'owner@example.com' and own.check_password('own-pass-123')
    demo_admin = User.objects.get(email=seed_demo.ADMIN_EMAIL)
    assert demo_admin.username != 'admin' and demo_admin.is_superuser
    resp = client.post(reverse('login'), {'email': seed_demo.ADMIN_EMAIL, 'password': seed_demo.DEMO_PASSWORD})
    assert resp.status_code == 200
