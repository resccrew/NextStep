"""Free / public e-mail providers. A recruiter on one of these domains is independent;
any other domain is treated as a corporate one (company recruiter + e-mail code).
Keep in step with PUBLIC_EMAIL_DOMAINS in frontend/api.js."""

PUBLIC_EMAIL_DOMAINS = frozenset({
    'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
    'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'wp.pl', 'o2.pl', 'onet.pl', 'onet.eu',
    'interia.pl', 'interia.eu', 'op.pl', 'gazeta.pl', 'tlen.pl', 'poczta.fm', 'vp.pl', 'ukr.net', 'i.ua', 'meta.ua',
    'gmx.com', 'gmx.net', 'mail.com', 'yandex.com', 'aol.com', 'zoho.com',
})


def email_domain(email):
    return email.rsplit('@', 1)[-1].strip().lower() if '@' in email else ''


def is_public_domain(domain):
    return domain.lower() in PUBLIC_EMAIL_DOMAINS
