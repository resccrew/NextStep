from users.models import User


def unique_username(email):
    """Username from the e-mail local part, with a numeric suffix if it is taken."""
    base = (email.split('@')[0] or 'user')[:140]
    username, counter = base, 1
    while User.objects.filter(username=username).exists():
        username = f'{base}{counter}'
        counter += 1
    return username
