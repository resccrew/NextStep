"""Parser for free-text salary strings scraped from job boards.

Conventions: amounts are monthly. Annual figures ("rocznie", "per year", "/y")
are divided by 12 and rounded. Hourly rates, percentages/VAT, bare years
(1990-2100 without currency or "k") and implausible values (< 1000) are ignored.
"""

import re

CURRENCIES = [
    (re.compile(r'pln|zł|zl|złotych'), 'PLN'),
    (re.compile(r'eur|€'), 'EUR'),
    (re.compile(r'usd|\$'), 'USD'),
    (re.compile(r'gbp|£'), 'GBP'),
    (re.compile(r'chf'), 'CHF'),
]

_NOISE = re.compile(r'\b(b2b|brutto|netto|uop|uz|umowa|gross|net|mies\.?|miesiąc|miesięcznie|monthly|month)\b|/\s*m(c|ies)?\b')
_ANNUAL = re.compile(r'\b(rok|rocznie|rocznych|year|yearly|annual|annually|annum)\b|/\s*(y|yr|rok)\b')
_IGNORED = re.compile(r'\d+(?:[.,]\d+)?\s*%|\bvat\s*\d+(?:[.,]\d+)?')
_HOURLY = re.compile(r'/\s*(h|godz)|\bper hour\b|\bhourly\b|\bza godzin|\bstawka godzinowa')
_NUMBER = re.compile(r'(\d{1,3}(?:[ \u00a0,.]\d{3})+|\d+)(?:[.,](\d+))?\s*(k\b)?')
_YEAR_RANGE = (1990, 2100)
_MIN_PLAUSIBLE = 1000
_EMPTY = (None, None, '')


def _detect_currency(text: str) -> str:
    for pattern, code in CURRENCIES:
        if pattern.search(text):
            return code
    return ''


def parse_salary(raw):
    """Parse a salary string into ``(min, max, currency)``.

    Returns ``(None, None, '')`` for empty, hourly or unparsable input. A single
    number gives min == max; "od X" sets only min; "do X" sets only max.
    """
    if not isinstance(raw, str):
        return _EMPTY
    text = raw.strip().casefold()
    if not text or _HOURLY.search(text):
        return _EMPTY

    currency = _detect_currency(text)
    annual = bool(_ANNUAL.search(text))
    cleaned = _IGNORED.sub(' ', _NOISE.sub(' ', text))

    matches = list(_NUMBER.finditer(cleaned))
    if not matches or len(matches) > 2:
        return _EMPTY

    values = []
    has_k = []
    spans = []
    for match in matches:
        digits = re.sub(r'[ \u00a0,.]', '', match.group(1))
        number = float(digits + ('.' + match.group(2) if match.group(2) else ''))
        k_suffix = bool(match.group(3))
        if not currency and not k_suffix and _YEAR_RANGE[0] <= number <= _YEAR_RANGE[1]:
            continue
        values.append(number * 1000 if k_suffix else number)
        has_k.append(k_suffix)
        spans.append(match.start())

    if not values:
        return _EMPTY

    if len(values) == 2 and has_k[1] and not has_k[0] and values[0] < 1000:
        values[0] *= 1000

    if annual:
        values = [v / 12 for v in values]

    ints = [int(round(v)) for v in values]
    if max(ints) < _MIN_PLAUSIBLE:
        return _EMPTY

    if len(ints) == 2:
        return min(ints), max(ints), currency

    prefix = cleaned[:spans[0]]
    if re.search(r'\b(od|from|min)\b', prefix):
        return ints[0], None, currency
    if re.search(r'\b(do|up to|max)\b', prefix):
        return None, ints[0], currency
    return ints[0], ints[0], currency
