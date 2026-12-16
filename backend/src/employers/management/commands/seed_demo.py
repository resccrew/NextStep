"""Idempotent demo data for local development. Refuses to run with DEBUG=False."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models.signals import post_save

from employers import signals
from employers.models import EmployerProfile, Invitation
from employers.services.matching import recompute_matches
from jobs.models import Company, Job
from recruiting.models import Application, Offer, RecruiterProfile
from users.services.accounts import unique_username
from recruiting.services.jobs import new_platform_job, salary_text
from users.models import UserProfile

# Development-only password shared by every demo account. Not a secret.
DEMO_PASSWORD = 'demo-pass-123'

User = get_user_model()

ADMIN_EMAIL = 'admin@nextstep.local'
RECRUITER_EMAIL = 'recruiter@nextstep.local'
INDIE_RECRUITER_EMAIL = 'indie-recruiter@nextstep.local'
EMPLOYER_EMAIL = 'employer@nextstep.local'
PENDING_EMAIL = 'pending@nextstep.local'
CANDIDATE_LOGIN_EMAIL = 'candidate@nextstep.local'

CANDIDATES = [
    # (email, first, last, role, level, salary, skills, formats, visible)
    (CANDIDATE_LOGIN_EMAIL, 'Anna', 'Demo', 'Backend Developer', 'senior', 20000,
     ['Python', 'Django', 'PostgreSQL', 'Docker'], ['remote', 'hybrid'], True),
    ('cand01@nextstep.local', 'Jan', 'Kowalski', 'Python Developer', 'senior', 21000,
     ['Python', 'Django', 'PostgreSQL', 'Kubernetes', 'AWS'], ['remote'], True),
    ('cand02@nextstep.local', 'Ewa', 'Nowak', 'Backend Developer', 'middle', 15000,
     ['Python', 'Django', 'Docker'], ['remote', 'hybrid'], True),
    ('cand03@nextstep.local', 'Piotr', 'Wiśniewski', 'Frontend Developer', 'middle', 13000,
     ['React', 'TypeScript', 'JavaScript', 'GraphQL'], ['hybrid'], True),
    ('cand04@nextstep.local', 'Maria', 'Wójcik', 'Frontend Developer', 'senior', 17000,
     ['React', 'TypeScript', 'JavaScript', 'Next.js'], ['remote', 'hybrid'], True),
    ('cand05@nextstep.local', 'Tomasz', 'Kamiński', 'Full Stack Developer', 'middle', 14000,
     ['React', 'Node.js', 'JavaScript', 'PostgreSQL'], ['remote'], True),
    ('cand06@nextstep.local', 'Katarzyna', 'Lewandowska', 'Python Developer', 'junior', 7000,
     ['Python', 'Django'], ['remote', 'office'], True),
    ('cand07@nextstep.local', 'Michał', 'Zieliński', 'DevOps Engineer', 'senior', 23000,
     ['Docker', 'Kubernetes', 'AWS', 'Terraform', 'Linux'], ['remote'], True),
    ('cand08@nextstep.local', 'Agnieszka', 'Szymańska', 'Data Engineer', 'middle', 16000,
     ['Python', 'SQL', 'Spark', 'Airflow'], ['remote', 'hybrid'], True),
    ('cand09@nextstep.local', 'Marcin', 'Dąbrowski', 'Backend Developer', 'lead', 30000,
     ['Python', 'Django', 'PostgreSQL', 'AWS', 'Docker'], ['remote'], False),
    ('cand10@nextstep.local', 'Joanna', 'Kozłowska', 'Frontend Developer', 'junior', 6500,
     ['JavaScript', 'React', 'CSS'], ['office'], False),
    ('cand11@nextstep.local', 'Paweł', 'Jankowski', 'QA Engineer', 'middle', 11000,
     ['Selenium', 'Pytest', 'Python'], ['hybrid'], False),
]

ACME = 'Acme Software'

JOBS = [
    # (company, slug, title, description, location, salary, mode, level, tags, required, nice, link)
    (ACME, 'acme-senior-python', 'Senior Python Developer',
     'Budujemy platformę SaaS. Python i Django, PostgreSQL, praca w małym zespole.',
     'Warszawa', '18 000 - 24 000 PLN', 'remote', 'senior',
     ['Python', 'Django', 'PostgreSQL', 'Docker', 'Kubernetes', 'AWS'],
     ['Python', 'Django', 'PostgreSQL'], ['Docker', 'Kubernetes', 'AWS'], True),
    (ACME, 'acme-frontend-react', 'Frontend Developer (React)',
     'Rozwijamy aplikację webową w React i TypeScript.',
     'Kraków', '12 000 - 16 000 PLN', 'hybrid', 'middle',
     ['React', 'TypeScript', 'JavaScript', 'GraphQL', 'Next.js'],
     ['React', 'TypeScript', 'JavaScript'], ['GraphQL', 'Next.js'], True),
    (ACME, 'acme-devops', 'DevOps Engineer',
     'Infrastruktura w chmurze, Kubernetes i Terraform.',
     'Wrocław', '20 000 - 26 000 PLN', 'remote', 'senior',
     ['Docker', 'Kubernetes', 'AWS', 'Terraform'], ['Docker', 'Kubernetes'], ['Terraform', 'AWS'], False),
    (ACME, 'acme-junior-qa', 'Junior QA Engineer',
     'Testy ręczne i automatyczne.', 'Gdańsk', '6 000 - 8 000 PLN', 'office', 'junior',
     ['Selenium', 'Pytest'], ['Selenium'], ['Pytest'], False),
    ('Globex', 'globex-java', 'Java Developer', 'Systemy bankowe.', 'Warszawa',
     '14 000 - 18 000 PLN', 'hybrid', 'middle', ['Java', 'Spring', 'SQL'], [], [], False),
    ('Initech', 'initech-data', 'Data Engineer', 'Hurtownia danych i pipeline\'y.', 'Poznań',
     '15 000 - 20 000 PLN', 'remote', 'senior', ['Python', 'SQL', 'Spark', 'Airflow'], [], [], False),
    ('Umbrella', 'umbrella-go', 'Go Developer', 'Mikroserwisy w Go.', 'Łódź',
     '16 000 - 22 000 PLN', 'remote', 'senior', ['Go', 'Kubernetes', 'PostgreSQL'], [], [], False),
    ('Hooli', 'hooli-kotlin', 'Mobile Developer (Kotlin)', 'Aplikacja mobilna na Androida.', 'Katowice',
     '13 000 - 17 000 PLN', 'hybrid', 'middle', ['Kotlin', 'Android'], [], [], False),
]


class Command(BaseCommand):
    help = 'Create idempotent demo data (accounts, candidates, jobs, matches). Development only.'

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError('seed_demo is disabled when DEBUG is False.')

        # Matching is computed synchronously below; keep signals from hitting the broker.
        post_save.disconnect(signals.job_saved, sender=Job)
        post_save.disconnect(signals.profile_saved, sender=UserProfile)
        try:
            with transaction.atomic():
                self._create_admin()
                employer = self._create_employer(EMPLOYER_EMAIL, 'employer', ACME, 'verified')
                self._create_employer(PENDING_EMAIL, 'pending', 'Pending Corp', 'pending')
                profiles = self._create_candidates()
                linked_jobs = self._create_jobs(employer)
                self._create_invitation(linked_jobs[0], profiles[CANDIDATE_LOGIN_EMAIL])
                recruiter = self._create_recruiter(RECRUITER_EMAIL, 'recruiter', 'Anna Rekruterka',
                                                   RecruiterProfile.KIND_COMPANY, ACME)
                self._create_recruiter_job(recruiter, profiles[CANDIDATE_LOGIN_EMAIL])
                indie = self._create_recruiter(INDIE_RECRUITER_EMAIL, 'indie-recruiter', 'Piotr Niezależny',
                                               RecruiterProfile.KIND_INDEPENDENT, '')
                self._create_offer(indie, profiles[CANDIDATE_LOGIN_EMAIL])
        finally:
            post_save.connect(signals.job_saved, sender=Job)
            post_save.connect(signals.profile_saved, sender=UserProfile)

        for job in linked_jobs:
            recompute_matches(job)

        self._report()

    def _upsert_user(self, email, username, **extra):
        user = User.objects.filter(email=email).first()
        if user is None:
            # the username may already belong to a real account (e.g. a superuser named "admin"):
            # never touch it, take a free one instead; demo logins go by e-mail anyway
            if User.objects.filter(username=username).exists():
                username = unique_username(f'{username}@x')
            user = User.objects.create(email=email, username=username)
        for key, value in extra.items():
            setattr(user, key, value)
        user.set_password(DEMO_PASSWORD)
        user.save()
        return user

    def _create_admin(self):
        self._upsert_user(ADMIN_EMAIL, 'admin', is_staff=True, is_superuser=True)

    def _create_employer(self, email, username, company_name, status):
        user = self._upsert_user(email, username, account_type='employer')
        company, _ = Company.objects.get_or_create(
            name=company_name, defaults={'logo_letter': company_name[:1], 'domain': 'example.com'})
        profile, _ = EmployerProfile.objects.get_or_create(user=user, defaults={'company': company})
        profile.company, profile.status = company, status
        profile.save()
        return profile

    def _create_candidates(self):
        profiles = {}
        for email, first, last, role, level, salary, skills, formats, visible in CANDIDATES:
            user = self._upsert_user(email, email.split('@')[0], first_name=first, last_name=last,
                                     onboarding_done=True)
            profile, _ = UserProfile.objects.get_or_create(user=user)
            profile.role, profile.experience, profile.salary = role, level, salary
            profile.skills, profile.formats, profile.visible_to_employers = skills, formats, visible
            profile.open_to_offers = visible
            profile.cv_text = f'{first} {last} - {role}. Doświadczenie: {", ".join(skills)}.'
            profile.save()
            profiles[email] = profile
        return profiles

    def _create_recruiter(self, email, username, name, kind, company_name):
        user = self._upsert_user(email, username, account_type='recruiter', first_name=name, onboarding_done=True)
        RecruiterProfile.objects.update_or_create(user=user, defaults={
            'kind': kind, 'company_name': company_name, 'email_domain': email.rsplit('@', 1)[1],
            'email_verified': True, 'company_approved': kind == RecruiterProfile.KIND_COMPANY,
        })
        return user

    def _create_recruiter_job(self, recruiter, applicant_profile):
        """One job published on the platform by the demo recruiter, with one direct application."""
        url = 'https://nextstep.local/jobs/demo-recruiter-python'
        job = Job.objects.filter(original_url=url).first() or new_platform_job(recruiter)
        job.original_url, job.posted_by, job.is_active = url, recruiter, True
        job.title = 'Python Developer (Django) — oferta NextStep'
        job.description = ('Acme Software szuka osoby do zespołu platformy B2B. Pracujemy w Django, '
                           'PostgreSQL i Celery, wdrażamy na AWS. Aplikuj bezpośrednio przez NextStep.')
        job.tags = job.required_skills = ['Python', 'Django', 'PostgreSQL', 'Celery']
        job.experience_level, job.work_mode, job.location = 'middle', 'remote', 'Zdalnie'
        job.salary_min, job.salary_max, job.salary_currency = 15000, 21000, 'PLN'
        job.salary = salary_text(15000, 21000)
        job.save()
        Application.objects.get_or_create(job=job, candidate=applicant_profile.user)

    def _create_offer(self, recruiter, candidate_profile):
        """An offer from the independent recruiter (opens a chat); created once, never re-sent."""
        if Offer.objects.filter(recruiter=recruiter, candidate=candidate_profile.user).exists():
            return
        from recruiting.services.offers import send_offers
        send_offers(recruiter, [candidate_profile.user_id], title='Propozycja współpracy: Backend Developer',
                    terms='16 000 – 22 000 zł B2B · Zdalnie',
                    text=('Cześć! Rekrutuję do software house\'u z Krakowa, który szuka osoby do zespołu '
                          'backendowego (Python, Django). Twój profil bardzo nam pasuje — '
                          'chętnie opowiem o szczegółach na krótkiej rozmowie.'))

    def _create_jobs(self, employer):
        linked = []
        for (company_name, slug, title, description, location, salary, mode, level,
             tags, required, nice, link) in JOBS:
            company, _ = Company.objects.get_or_create(
                name=company_name, defaults={'logo_letter': company_name[:1]})
            url = f'https://demo.nextstep.local/jobs/{slug}'
            job, _ = Job.objects.get_or_create(original_url=url, defaults={'company': company, 'title': title})
            job.company, job.title, job.description = company, title, description
            job.location, job.salary, job.work_mode, job.experience_level = location, salary, mode, level
            job.employment_type, job.tags = 'full_time', tags
            job.required_skills, job.nice_skills = required, nice
            job.salary_min = job.salary_max = None
            job.employer = employer if link else None
            job.save()
            if link:
                linked.append(job)
        return linked

    def _create_invitation(self, job, profile):
        Invitation.objects.get_or_create(
            job=job, profile=profile, kind='interview', status__in=Invitation.ACTIVE_STATUSES,
            defaults={'message': 'Cześć! Chętnie porozmawiamy o roli Senior Python Developer.'})

    def _report(self):
        out = self.stdout.write
        out('Demo data ready. Logins (password: DEMO_PASSWORD in ' + __file__ + '):')
        out(f'  admin (Django admin):      {ADMIN_EMAIL}')
        out(f'  employer (verified, {ACME}): {EMPLOYER_EMAIL}')
        out(f'  employer (pending):        {PENDING_EMAIL}')
        out(f'  recruiter (company, {ACME}): {RECRUITER_EMAIL}')
        out(f'  recruiter (independent):   {INDIE_RECRUITER_EMAIL}')
        out(f'  candidate (visible):       {CANDIDATE_LOGIN_EMAIL}')
        out('  other candidates:          cand01..cand11@nextstep.local '
            '(cand09-cand11 hidden from employers and not open to offers)')
