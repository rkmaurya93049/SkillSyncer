import logging
import os
import re
from functools import lru_cache
from typing import Any

from dotenv import load_dotenv
from langchain_google_genai import ChatGoogleGenerativeAI

load_dotenv()

logger = logging.getLogger(__name__)
DEFAULT_GEMINI_MODEL = "gemini-3.7-flash"
FALLBACK_GEMINI_MODELS = ("gemini-3.5-flash", "gemini-3.5-flash-lite")


@lru_cache(maxsize=4)
def get_model(model_name: str | None = None):
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        return None

    chosen = model_name or os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
    return ChatGoogleGenerativeAI(
        model=chosen,
        temperature=0.1,
        max_output_tokens=1000,
        timeout=15,
        max_retries=0,
        api_key=api_key,
    )


def _content_to_text(content: Any) -> str:
    """Normalize LangChain/Gemini message content into plain text.

    Newer Gemini/LangChain versions can return either a plain string or a
    list of structured content blocks. The suggestion parser only needs the
    textual portions, so collect them safely before applying regex parsing.
    """
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    if isinstance(content, bytes):
        return content.decode("utf-8", errors="replace")

    if isinstance(content, (list, tuple)):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
                continue
            if isinstance(item, dict):
                text = item.get("text") or item.get("content")
                if isinstance(text, str):
                    parts.append(text)
                continue

            text = getattr(item, "text", None)
            if isinstance(text, str):
                parts.append(text)

        return "\n".join(part for part in parts if part).strip()

    return str(content)


def parse_suggestion(text: str, max_per_section: int = 5) -> dict:
    text = _content_to_text(text)

    def extract_section(header: str) -> list:
        pattern = rf"{re.escape(header)}.*?:\s*(.*?)(?:\n\n|\Z)"
        match = re.search(pattern, text, re.DOTALL | re.IGNORECASE)
        if not match:
            return []

        bullets = re.findall(r"(?:^|\n)\s*(?:[-*•]|\d+\.)\s+(.*)", match.group(1))
        cleaned = [re.sub(r"\*\*|__|\*", "", bullet).strip() for bullet in bullets]
        return [item for item in cleaned if item][:max_per_section]

    return {
        "resume_fixes": extract_section("Resume Fixes"),
        "skills_to_add": extract_section("Skills to Add"),
        "experience_suggestions": extract_section("Experience Suggestions"),
    }


def _fallback_suggestions(missing_skills: list, role: str, error: str | None = None) -> dict:
    skills = [str(skill).strip() for skill in missing_skills if str(skill).strip()][:5]
    return {
        "error": error,
        "resume_fixes": [
            f"Tailor the summary and project bullets to the {role} requirements.",
            "Use measurable outcomes and concrete technologies in experience/project bullets.",
        ],
        "skills_to_add": skills,
        "experience_suggestions": [
            "Add a focused project or practical example demonstrating the highest-priority missing skills."
        ],
    }


def generate_suggestions(missing_skills: list, role: str, score: float | None = None) -> dict:
    primary = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
    if not os.getenv("GEMINI_API_KEY"):
        return _fallback_suggestions(
            missing_skills,
            role,
            error="GEMINI_API_KEY is not configured; deterministic fallback suggestions were returned.",
        )

    prompt = f"""
The candidate is applying for a role as {role}.
Their resume received a relevance score of {score}/100.
The following must-have skills were missing: {', '.join(missing_skills) if missing_skills else 'None explicitly detected'}.

Suggest concise, practical improvements. Format the response using exactly these sections:

Resume Fixes:
- bullet points

Skills to Add:
- bullet points

Experience Suggestions:
- bullet points
"""

    candidate_models = [primary, *(m for m in FALLBACK_GEMINI_MODELS if m != primary)]
    for model_name in candidate_models:
        model = get_model(model_name)
        if model is None:
            continue
        try:
            response = model.invoke(prompt)
            response_text = _content_to_text(response.content)
            parsed = parse_suggestion(response_text)
            if any(parsed.values()):
                parsed["error"] = None
                return parsed
            logger.warning("Gemini model %s returned unparseable response.", model_name)
        except Exception as exc:
            logger.warning("Gemini suggestion generation failed (%s): %s", model_name, exc)

    return _fallback_suggestions(
        missing_skills,
        role,
        error="Gemini service is currently unavailable; fallback suggestions were returned.",
    )
