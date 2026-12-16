from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail

from users.models import EmailCode, User

SUBJECTS = {
    EmailCode.PURPOSE_VERIFY_EMAIL: 'NextStep — potwierdź adres e-mail',
    EmailCode.PURPOSE_PASSWORD_RESET: 'NextStep — kod do zmiany hasła',
}
INTROS = {
    EmailCode.PURPOSE_VERIFY_EMAIL: 'Twój kod potwierdzający adres e-mail w NextStep:',
    EmailCode.PURPOSE_PASSWORD_RESET: 'Twój kod do ustawienia nowego hasła w NextStep:',
}


@shared_task
def send_code_email(user_id, purpose, code):
    user = User.objects.filter(pk=user_id).first()
    if user is None:
        return f'[users] user {user_id} not found'
    body = (
        f'{INTROS[purpose]}\n\n    {code}\n\n'
        'Kod jest ważny 15 minut. Jeśli to nie Ty, zignoruj tę wiadomość.\n'
    )
    send_mail(SUBJECTS[purpose], body, settings.DEFAULT_FROM_EMAIL, [user.email])
    return f'[users] {purpose} code sent to user {user_id}'
