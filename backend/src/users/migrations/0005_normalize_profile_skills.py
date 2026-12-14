from django.db import migrations

from jobs.services.skills import normalize_skills

BATCH_SIZE = 500


def normalize_existing_profiles(apps, schema_editor):
    UserProfile = apps.get_model('users', 'UserProfile')
    batch = []
    for profile in UserProfile.objects.all().iterator(chunk_size=BATCH_SIZE):
        current = profile.skills or []
        normalized = normalize_skills(current)
        if normalized == current:
            continue
        profile.skills = normalized
        batch.append(profile)
        if len(batch) >= BATCH_SIZE:
            UserProfile.objects.bulk_update(batch, ['skills'], batch_size=BATCH_SIZE)
            batch = []
    if batch:
        UserProfile.objects.bulk_update(batch, ['skills'], batch_size=BATCH_SIZE)


class Migration(migrations.Migration):
    # Not atomic: batches are idempotent and must not hold one long transaction.
    atomic = False

    dependencies = [
        ('users', '0004_user_account_type_userprofile_visible_to_employers'),
    ]

    operations = [
        # Reverse is a no-op: the original spelling of skills is lost once normalized.
        migrations.RunPython(normalize_existing_profiles, migrations.RunPython.noop),
    ]
