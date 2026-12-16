import pytest

from jobs.services.skills import normalize_skill, normalize_skills
from jobs.services.tag_matcher import fallback_tag_match


@pytest.mark.parametrize('raw,expected', [
    ('ReactJS', 'React'), ('React.js', 'React'), ('react', 'React'),
    ('Node', 'Node.js'), ('NodeJS', 'Node.js'), ('node.js', 'Node.js'),
    ('TS', 'TypeScript'), ('typescript', 'TypeScript'),
    ('JS', 'JavaScript'), ('Postgres', 'PostgreSQL'), ('k8s', 'Kubernetes'),
    ('  golang ', 'Go'), ('C Sharp', 'C#'), ('dotnet', '.NET'),
])
def test_known_aliases(raw, expected):
    assert normalize_skill(raw) == expected


def test_unknown_skill_keeps_case_and_strips():
    assert normalize_skill('  FooBarLang ') == 'FooBarLang'


@pytest.mark.parametrize('raw', ['', '   ', None, 5])
def test_empty_or_invalid_returns_none(raw):
    assert normalize_skill(raw) is None


def test_normalize_skills_dedups_and_keeps_order():
    assert normalize_skills(['ReactJS', 'python', 'react', 'Python', '', 'Foo', 'foo']) == ['React', 'Python', 'Foo']


def test_normalize_skills_empty():
    assert normalize_skills(None) == []
    assert normalize_skills([]) == []


def test_fallback_tag_match_uses_normalized_skills():
    result = fallback_tag_match({'skills': ['ReactJS', 'TS']}, {'tags': ['React', 'TypeScript', 'Docker']})
    assert result['matched_skills'] == ['react', 'typescript']
    assert result['missing_skills'] == ['docker']
    assert result['match_percent'] == 67
