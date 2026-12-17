import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from users.models import ProfilePost, UserProfile
from users.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

# Minimal valid 1x1 PNG header + payload
PNG_BYTES = (
    b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01'
    b'\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0'
    b'\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82'
)


@pytest.fixture
def auth_client():
    def _make(user=None):
        u = user or UserFactory()
        client = APIClient()
        client.force_authenticate(user=u)
        return client, u
    return _make


def test_avatar_upload_and_delete(auth_client, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    client, user = auth_client()

    upload = SimpleUploadedFile('me.png', PNG_BYTES, content_type='image/png')
    res = client.post('/api/users/avatar/', {'avatar': upload}, format='multipart')
    assert res.status_code == 200
    assert res.data['avatar_url'] is not None
    assert '/media/avatars/' in res.data['avatar_url']

    me = client.get('/api/users/me/')
    assert me.status_code == 200
    assert me.data['avatar_url'] == res.data['avatar_url']

    deleted = client.delete('/api/users/avatar/')
    assert deleted.status_code == 200
    assert deleted.data['avatar_url'] is None


def test_cover_upload_and_delete(auth_client, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    client, user = auth_client()

    upload = SimpleUploadedFile('banner.png', PNG_BYTES, content_type='image/png')
    res = client.post('/api/users/cover/', {'cover': upload}, format='multipart')
    assert res.status_code == 200
    assert res.data['cover_url'] is not None
    assert '/media/covers/' in res.data['cover_url']

    me = client.get('/api/users/me/')
    assert me.status_code == 200
    assert me.data['cover_url'] == res.data['cover_url']

    deleted = client.delete('/api/users/cover/')
    assert deleted.status_code == 200
    assert deleted.data['cover_url'] is None


def test_avatar_rejects_invalid_file(auth_client, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    client, _ = auth_client()

    bad = SimpleUploadedFile('fake.png', b'not a real png file', content_type='image/png')
    res = client.post('/api/users/avatar/', {'avatar': bad}, format='multipart')
    assert res.status_code == 400

    wrong_ext = SimpleUploadedFile('script.txt', PNG_BYTES, content_type='text/plain')
    res2 = client.post('/api/users/avatar/', {'avatar': wrong_ext}, format='multipart')
    assert res2.status_code == 400


def test_bio_saved_via_onboarding_and_exposed_in_me(auth_client):
    client, user = auth_client()
    res = client.patch(
        '/api/users/onboarding/',
        {'role': 'Backend Engineer', 'skills': ['Python', 'Django'], 'bio': 'Buduję API w Django.'},
        format='json',
    )
    assert res.status_code == 200
    assert res.data['bio'] == 'Buduję API w Django.'

    me = client.get('/api/users/me/')
    assert me.status_code == 200
    assert me.data['bio'] == 'Buduję API w Django.'


def test_posts_crud_and_permissions(auth_client):
    client_a, user_a = auth_client()
    client_b, user_b = auth_client()

    created = client_a.post('/api/users/posts/', {'content': 'Pierwszy wpis o Django!'}, format='json')
    assert created.status_code == 201
    post_id = created.data['id']
    assert created.data['is_owner'] is True
    assert created.data['author_id'] == user_a.id

    # User B can list User A's posts
    listed = client_b.get(f'/api/users/posts/?user_id={user_a.id}')
    assert listed.status_code == 200
    assert len(listed.data) == 1
    assert listed.data[0]['is_owner'] is False

    # User B cannot edit or delete User A's post
    assert client_b.patch(f'/api/users/posts/{post_id}/', {'content': 'hacked'}, format='json').status_code == 403
    assert client_b.delete(f'/api/users/posts/{post_id}/').status_code == 403

    # User A can edit and delete
    edited = client_a.patch(f'/api/users/posts/{post_id}/', {'content': 'Zaktualizowany wpis.'}, format='json')
    assert edited.status_code == 200
    assert edited.data['content'] == 'Zaktualizowany wpis.'

    assert client_a.delete(f'/api/users/posts/{post_id}/').status_code == 204
    assert ProfilePost.objects.filter(pk=post_id).count() == 0


def test_public_profile_visible_to_other_users(auth_client):
    client_a, user_a = auth_client()
    client_b, _ = auth_client()

    profile, _ = UserProfile.objects.get_or_create(user=user_a)
    profile.role = 'Fullstack Developer'
    profile.experience = 'senior'
    profile.skills = ['React', 'Python']
    profile.bio = 'Lubię czysty kod.'
    profile.cv_text = '5 lat doświadczenia w React i Pythonie.'
    profile.save()
    ProfilePost.objects.create(author=user_a, content='Szukam ciekawych wyzwań produktowych.')

    res = client_b.get(f'/api/users/profiles/{user_a.id}/')
    assert res.status_code == 200
    assert res.data['id'] == user_a.id
    assert res.data['is_me'] is False
    assert res.data['role'] == 'Fullstack Developer'
    assert res.data['bio'] == 'Lubię czysty kod.'
    assert res.data['cv_text'] == '5 lat doświadczenia w React i Pythonie.'
    assert len(res.data['posts']) == 1
    assert res.data['posts_count'] == 1
