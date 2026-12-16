"""SkillProof integration point (NOT implemented yet).

SkillProof (skill tests, certificates, anti-fraud) is out of scope for now.
When it exists, this function must return the candidate's confirmed skills:

    {'Python': {'grade': 'A', 'score': 92}, 'React': {'grade': 'B', 'score': 78}}

Keys are canonical skill names (see ``jobs.services.skills``). The matching
logic (``employers.services.matching.score_candidate``) already awards the
"verified skills" component (weight 10) on top of this interface, so until the
function returns data that component is simply 0 and ``certificate_grade`` on
candidate cards is ``None``.
"""


def get_verified_skills(profile) -> dict:
    return {}
