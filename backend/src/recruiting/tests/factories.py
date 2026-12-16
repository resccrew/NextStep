import factory

from employers.tests.factories import UserProfileFactory
from jobs.tests.factories import CompanyFactory, JobFactory
from recruiting.models import RecruiterProfile
from users.tests.factories import UserFactory


class RecruiterFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = RecruiterProfile

    user = factory.SubFactory(UserFactory, account_type='recruiter', first_name='Anna', last_name='Rekruter')
    kind = 'company'
    company_name = 'Nordwave Software'
    email_domain = 'nordwave.pl'
    email_verified = True
    company_approved = True


class CandidateFactory(UserProfileFactory):
    """Candidate profile; open to offers unless told otherwise."""
    open_to_offers = True


class OwnJobFactory(JobFactory):
    posted_by = factory.SubFactory(UserFactory, account_type='recruiter')
    company = factory.SubFactory(CompanyFactory)
    title = 'Senior Python Developer'
    tags = factory.LazyFunction(lambda: ['Python', 'Django', 'PostgreSQL'])
    required_skills = factory.LazyFunction(lambda: ['Python', 'Django', 'PostgreSQL'])
    experience_level = 'senior'
    work_mode = 'remote'
