"""Skill dictionary: maps spelling variants of IT skills to one canonical name.

Lookup is case-insensitive and ignores spaces, dots, dashes, underscores and
slashes ("React.js", "react js" and "REACTJS" are the same key). Unknown skills
keep their original spelling (stripped); comparisons must always go through
``skill_key`` (casefold) so that such skills still match case-insensitively.
"""

import re

CANONICAL_ALIASES = {
    'React': ['react', 'reactjs', 'react.js', 'react js'],
    'Node.js': ['node', 'nodejs', 'node.js', 'node js'],
    'TypeScript': ['ts', 'typescript'],
    'JavaScript': ['js', 'javascript', 'ecmascript', 'es6'],
    'Python': ['python', 'python3', 'py'],
    'PostgreSQL': ['postgres', 'postgresql', 'psql', 'pgsql'],
    'Kubernetes': ['k8s', 'kubernetes', 'kube'],
    'Docker': ['docker', 'dockerfile'],
    'Vue.js': ['vue', 'vuejs', 'vue.js', 'vue3'],
    'Angular': ['angular', 'angularjs', 'angular.js'],
    'Next.js': ['next', 'nextjs', 'next.js'],
    'Django': ['django'],
    'Django REST Framework': ['drf', 'django rest framework', 'django-rest-framework'],
    'Flask': ['flask'],
    'FastAPI': ['fastapi', 'fast api'],
    'Java': ['java', 'java8', 'java11', 'java17'],
    'Spring': ['spring', 'spring boot', 'springboot', 'spring framework'],
    'Kotlin': ['kotlin'],
    'Swift': ['swift'],
    'C#': ['c#', 'csharp', 'c sharp'],
    'C++': ['c++', 'cpp'],
    '.NET': ['.net', 'dotnet', 'dot net', 'net core', '.net core', 'asp.net'],
    'Go': ['go', 'golang'],
    'Rust': ['rust'],
    'PHP': ['php'],
    'Laravel': ['laravel'],
    'Ruby': ['ruby'],
    'Ruby on Rails': ['rails', 'ruby on rails', 'ror'],
    'SQL': ['sql'],
    'MySQL': ['mysql'],
    'MongoDB': ['mongo', 'mongodb'],
    'Redis': ['redis'],
    'Elasticsearch': ['elasticsearch', 'elastic search', 'elastic'],
    'Kafka': ['kafka', 'apache kafka'],
    'RabbitMQ': ['rabbitmq', 'rabbit mq', 'rabbit'],
    'AWS': ['aws', 'amazon web services'],
    'Azure': ['azure', 'microsoft azure'],
    'GCP': ['gcp', 'google cloud', 'google cloud platform'],
    'Terraform': ['terraform'],
    'Ansible': ['ansible'],
    'Jenkins': ['jenkins'],
    'CI/CD': ['ci/cd', 'cicd', 'ci cd'],
    'Git': ['git'],
    'GitHub Actions': ['github actions', 'githubactions'],
    'GitLab CI': ['gitlab ci', 'gitlabci', 'gitlab ci/cd'],
    'Linux': ['linux', 'gnu/linux'],
    'GraphQL': ['graphql', 'graph ql'],
    'REST API': ['rest', 'rest api', 'restful', 'restful api'],
    'HTML': ['html', 'html5'],
    'CSS': ['css', 'css3'],
    'Sass': ['sass', 'scss'],
    'Tailwind CSS': ['tailwind', 'tailwindcss', 'tailwind css'],
    'Redux': ['redux'],
    'Webpack': ['webpack'],
    'React Native': ['react native', 'reactnative', 'rn'],
    'Flutter': ['flutter'],
    'Celery': ['celery'],
    'Pandas': ['pandas'],
    'NumPy': ['numpy'],
    'PyTorch': ['pytorch', 'torch'],
    'TensorFlow': ['tensorflow', 'tf'],
    'Machine Learning': ['ml', 'machine learning'],
    'Spark': ['spark', 'apache spark', 'pyspark'],
    'Airflow': ['airflow', 'apache airflow'],
    'Figma': ['figma'],
    'Selenium': ['selenium'],
    'Cypress': ['cypress'],
    'Jest': ['jest'],
    'Pytest': ['pytest'],
    'Scrum': ['scrum'],
    'Agile': ['agile'],
}

_KEY_STRIP = re.compile(r'[\s._\-/]+')


def skill_key(value) -> str:
    """Comparison key: casefolded, whitespace-trimmed. Does not canonicalize."""
    if not isinstance(value, str):
        return ''
    return value.strip().casefold()


def _alias_key(value: str) -> str:
    folded = value.strip().casefold()
    if not _KEY_STRIP.sub('', folded):
        return folded
    return _KEY_STRIP.sub('', folded)


_LOOKUP = {}
for _canonical, _aliases in CANONICAL_ALIASES.items():
    for _alias in [_canonical, *_aliases]:
        _LOOKUP.setdefault(_alias_key(_alias), _canonical)


def normalize_skill(value):
    """Return the canonical skill name, the stripped input when unknown, or None when empty."""
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    return _LOOKUP.get(_alias_key(cleaned), cleaned)


def normalize_skills(values) -> list:
    """Normalize a list of skills; drops empties and case-insensitive duplicates, keeps order."""
    if not values:
        return []
    if isinstance(values, str):
        values = [values]
    result = []
    seen = set()
    for raw in values:
        name = normalize_skill(raw)
        if name is None:
            continue
        key = skill_key(name)
        if key in seen:
            continue
        seen.add(key)
        result.append(name)
    return result
