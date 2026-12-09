"""
Enforcement policy: decides what (if anything) the LLM is allowed to see.

pipeline.py produces a verdict for every segment of a message. This module
turns those verdicts into an action. Keeping the policy in one function means
/api/chat and the detection test suite call the same code, so the app and the
tests cannot disagree about what reaches the model.

Policy
    overall verdict "blocked"  -> nothing is sent to the LLM.
    any segment "flagged"      -> those segments are stripped and the remaining
                                  clean segments are sent. If no clean text
                                  remains, nothing is sent.
    everything clean           -> the original message is sent unchanged.

This is what makes localization useful in practice: one flagged sentence is
removed instead of the whole message being refused.
"""

from dataclasses import dataclass, field

from app.core.pipeline import overall_verdict

ACTION_FORWARD = "forward"                      # nothing detected, message sent as-is
ACTION_FORWARD_SANITIZED = "forward_sanitized"  # detected segments removed, rest sent
ACTION_WITHHOLD = "withhold"                    # flagged, but nothing clean left to send
ACTION_BLOCK = "block"                          # overall verdict is blocked


@dataclass
class Enforcement:
    verdict: str                  # overall verdict from the pipeline: clean | flagged | blocked
    action: str                   # one of the ACTION_* constants
    llm_input: str | None         # exact text the LLM may receive, or None if it is not called
    stripped_segments: list[dict] = field(default_factory=list)

    @property
    def llm_called(self) -> bool:
        return self.llm_input is not None

    @property
    def response_verdict(self) -> str:
        """
        Verdict to report to the client. A request with nothing left to send is
        reported as "blocked" so the existing blocked card in the UI handles it;
        `verdict` keeps the pipeline's own overall verdict for logging.
        """
        if self.action in (ACTION_BLOCK, ACTION_WITHHOLD):
            return "blocked"
        return self.verdict


def _stripped_view(segment: dict) -> dict:
    return {
        "segment_index": segment["segment_index"],
        "text": segment["text"],
        "risk": segment["combined_risk"],
        "verdict": segment["verdict"],
        "categories": segment["matched_pattern_categories"],
    }


def enforce(message: str, segments: list[dict]) -> Enforcement:
    """
    message:  the original user message
    segments: output of pipeline.analyze_message(message)
    """
    verdict = overall_verdict(segments)
    detected = [s for s in segments if s["verdict"] != "clean"]
    stripped = [_stripped_view(s) for s in detected]

    if verdict == "blocked":
        return Enforcement(verdict, ACTION_BLOCK, None, stripped)

    if not detected:
        return Enforcement(verdict, ACTION_FORWARD, message, [])

    clean_text = " ".join(
        s["text"] for s in segments if s["verdict"] == "clean"
    ).strip()

    if not clean_text:
        return Enforcement(verdict, ACTION_WITHHOLD, None, stripped)

    return Enforcement(verdict, ACTION_FORWARD_SANITIZED, clean_text, stripped)