"""The unit suite must never reach a live LLM or email provider (KES-14).

CI's backend job exports the repository's real provider keys. With them set,
about 40 unit tests call Anthropic, OpenAI or Resend for real. A stalled call
runs in a worker thread that pytest-timeout cannot stop, so the test holds its
slot for as long as the provider SDK waits (600 s per attempt, two retries),
and the backend job ran for hours. tests/conftest.py blanks these keys before
core.config loads; this test fails if that guard is removed.
"""

import os

import pytest

from core.config import get_settings

PROVIDER_KEYS = ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "RESEND_API_KEY")


@pytest.mark.parametrize("name", PROVIDER_KEYS)
def test_provider_key_is_blank_for_unit_tests(name):
    assert os.environ.get(name, "") == "", f"{name} leaked into the unit-test environment"
    assert getattr(get_settings(), name.lower()) == "", f"settings.{name.lower()} is set"
