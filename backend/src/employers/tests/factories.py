import factory

from employers.models import EmployerProfile
from jobs.tests.factories import CompanyFactory, JobFactory
from users.models import UserProfile
from users.tests.factories import UserFactory


class UserProfileFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = UserProfile

    user = factory.SubFactory(UserFactory, first_name='Jan', last_name='Kowalski')
    cv_text = 'SECRET CV TEXT of Jan Kowalski'
    role = 'Backend Developer'
    experience = 'middle'
    salary = 12000
    skills = factory.LazyFunction(lambda: ['Python', 'Django'])
    formats = factory.LazyFunction(lambda: ['remote'])
    visible_to_employers = True


class EmployerProfileFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = EmployerProfile

    user = factory.SubFactory(UserFactory, account_type='employer')
    company = factory.SubFactory(CompanyFactory)
    status = 'verified'


class LinkedJobFactory(JobFactory):
    employer = factory.SubFactory(EmployerProfileFactory)
    company = factory.SelfAttribute('employer.company')
    experience_level = 'middle'
    work_mode = 'remote'
    required_skills = factory.LazyFunction(lambda: ['Python', 'Django'])
