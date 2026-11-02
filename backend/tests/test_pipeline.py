from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.models import InterviewQuestion, KnowledgeNode, Quiz, RawPage, ReviewTask
from pipeline.models import Chunk, ParsedDoc, StructuredRecord, ValidatedCandidate
from pipeline.parsers.html_to_md import parse_html
from pipeline.parsers.normalize import (
    CHUNK_MAX_TOKENS,
    chunk_document,
    clean_markdown,
    estimate_tokens,
    sha1,
    slugify,
)
from pipeline.runner import PipelineRunner, RunOptions
from pipeline.spiders.base import FetchError, FetchResult
from pipeline.store import (
    approve_node,
    publish_node,
    reject_node,
    save_candidates,
    save_raw_pages,
)
from pipeline.structurers import RuleBasedStructurizer
from pipeline.validators import node_key_for, validate_record

SAMPLE_HTML = """<!doctype html>
<html>
<head>
  <title>Motors | PX4 Guide</title>
  <meta property="article:modified_time" content="2026-01-02T03:04:05Z">
</head>
<body>
  <nav>NAVIGATION_SHOULD_DISAPPEAR</nav>
  <article>
    <h1>Motors</h1>
    <p>Intro paragraph about motors, ESCs and propellers.</p>
    <h2>Brushless Motors</h2>
    <p>Brushless motors use an ESC to switch the three phase currents.</p>
    <ul><li>KV rating</li><li>Propeller matching</li></ul>
    <pre>pwm 400</pre>
    <h2>Wiring</h2>
    <table>
      <tr><th>Pin</th><th>Name</th></tr>
      <tr><td>1</td><td>VCC</td></tr>
    </table>
  </article>
  <footer>FOOTER_SHOULD_DISAPPEAR</footer>
  <script>var hidden = "SCRIPT_SHOULD_DISAPPEAR";</script>
</body>
</html>
"""

CONTENT = """## Brushless Motors

The ESC drives the brushless motor by switching the three phase currents in sequence. The flight controller sends PWM signals to the ESC to control motor speed, and a battery powers the ESC through the power module. PX4 supports many ESC and motor combinations for different airframes.

The IMU measures acceleration and the barometer measures altitude. A magnetometer provides heading and the GPS provides position. The estimator combines these sensors with EKF2 to produce a stable attitude estimate.

Calibration is required before the first flight. Arming is blocked when the flight controller detects a sensor failure, and failsafe triggers a return or land action. The telemetry radio and ground station show the current mission and waypoint list.
"""


def make_chunk(markdown: str = CONTENT, section: str = "Brushless Motors") -> Chunk:
    return Chunk(
        id="ch_test",
        doc_url="https://docs.px4.io/main/en/motors.html",
        source="px4",
        doc_title="Motors",
        section_title=section,
        anchor=slugify(section),
        markdown=markdown,
        token_estimate=estimate_tokens(markdown),
        content_hash=sha1(markdown),
        order=1,
    )


def make_candidate() -> ValidatedCandidate:
    chunk = make_chunk()
    node = RuleBasedStructurizer().structurize(chunk)
    record = StructuredRecord(
        chunk=chunk,
        node=node,
        degraded=True,
        structurizer="rule",
        note=RuleBasedStructurizer.note,
    )
    return validate_record(record)


def test_parse_extracts_article_and_markdown_structure():
    page = parse_html(SAMPLE_HTML)

    assert page.title == "Motors"
    assert page.updated_at == "2026-01-02T03:04:05Z"
    assert "NAVIGATION_SHOULD_DISAPPEAR" not in page.markdown
    assert "FOOTER_SHOULD_DISAPPEAR" not in page.markdown
    assert "SCRIPT_SHOULD_DISAPPEAR" not in page.markdown
    assert "## Brushless Motors" in page.markdown
    assert "- KV rating" in page.markdown
    assert "```\npwm 400\n```" in page.markdown
    assert "| Pin | Name |" in page.markdown
    assert "VCC" in page.markdown


def test_normalize_fixes_terms_and_slugs():
    assert clean_markdown("we use mavlink and px4 on ros 2") == "we use MAVLink and PX4 on ROS2"
    assert slugify("Brushless Motors!") == "brushless-motors"
    assert slugify("无刷电机") == "section"


def test_chunk_document_merges_short_sections_and_respects_max():
    long_paragraph = " ".join(
        ["The flight controller sends PWM signals to the ESC for motor control."] * 60
    )
    markdown = "\n\n".join(
        [
            "# Test Doc",
            "Short intro about PX4 and MAVLink telemetry.",
            "## Alpha",
            "The ESC drives the motor through PWM signals and a battery pack.",
            "## Beta",
            f"{long_paragraph}",
            "## Gamma",
            f"{long_paragraph}",
        ]
    )
    doc = ParsedDoc(
        url="https://docs.px4.io/main/en/test.html",
        source="px4",
        title="Test Doc",
        markdown=markdown,
        content_hash="hash",
        fetched_at="2026-01-01T00:00:00Z",
        raw_path="raw.html",
    )

    chunks = chunk_document(doc)

    assert len(chunks) >= 2
    assert all(chunk.token_estimate <= CHUNK_MAX_TOKENS * 1.15 for chunk in chunks)
    # 短小节应与相邻小节合并，而不是各自成为极小节点
    merged = [chunk for chunk in chunks if "## Alpha" in chunk.markdown]
    assert merged and "battery pack" in merged[0].markdown


def test_rule_structurizer_produces_grounded_quizzes():
    chunk = make_chunk()
    node = RuleBasedStructurizer().structurize(chunk)

    assert node.category == "HARDWARE"
    assert node.source_url == chunk.doc_url
    assert len(node.quizzes) == 3
    for quiz in node.quizzes:
        assert len(quiz.options) == 4
        assert len(set(quiz.options)) == 4
        assert 0 <= quiz.answer_index < 4
        assert "____" in quiz.stem
        # 正确答案必须来自原文术语，且解释为原句
        assert quiz.options[quiz.answer_index].lower() in CONTENT.lower()
        assert quiz.explanation in CONTENT
    assert node.interview_question is not None
    assert 4 <= len(node.interview_question.rubric_keywords) <= 6
    assert node.interview_question.reference_answer in CONTENT


def test_validate_flags_quality_and_duplicates():
    record = StructuredRecord(
        chunk=make_chunk(),
        node=RuleBasedStructurizer().structurize(make_chunk()),
        degraded=True,
        structurizer="rule",
    )

    candidate = validate_record(record)

    assert candidate.status == "NEEDS_REVIEW"
    assert "degraded_rule_structuring" in candidate.warnings
    assert candidate.node_key == node_key_for(candidate.title, candidate.category)

    record.node.quizzes[0].options = record.node.quizzes[0].options[:3]
    invalid = validate_record(record)
    assert invalid.status == "INVALID"
    assert "quiz_options_not_4" in invalid.errors

    duplicate = validate_record(
        StructuredRecord(chunk=make_chunk(), node=RuleBasedStructurizer().structurize(make_chunk())),
        existing_hashes={sha1(clean_markdown(CONTENT)): "kn_existing"},
    )
    assert duplicate.status == "DUPLICATE"
    assert duplicate.duplicate_of == "kn_existing"


def test_store_is_idempotent_and_review_state_machine(db):
    candidate = make_candidate()

    first = save_candidates(db, [candidate], "run_1")
    db.commit()
    assert first["created"] == 1
    node = db.scalar(select(KnowledgeNode).where(KnowledgeNode.node_key == candidate.node_key))
    assert node is not None and node.status == "PENDING"
    assert db.scalar(select(func.count()).select_from(Quiz).where(Quiz.node_id == node.id)) == 3
    assert (
        db.scalar(
            select(func.count()).select_from(InterviewQuestion).where(InterviewQuestion.node_id == node.id)
        )
        == 1
    )
    assert db.scalar(select(func.count()).select_from(ReviewTask)) == 1

    second = save_candidates(db, [candidate], "run_2")
    db.commit()
    assert second["skipped"] == 1
    assert db.scalar(select(func.count()).select_from(KnowledgeNode)) == 1
    assert db.scalar(select(func.count()).select_from(Quiz)) == 3

    with pytest.raises(ValueError):
        publish_node(db, node.id)
    approve_node(db, node.id, "tester")
    db.commit()
    assert db.get(KnowledgeNode, node.id).status == "APPROVED"
    publish_node(db, node.id, "tester")
    db.commit()
    assert db.get(KnowledgeNode, node.id).status == "PUBLISHED"

    task = db.scalar(select(ReviewTask).where(ReviewTask.node_id == node.id))
    assert task is not None and task.status == "PUBLISHED"


def test_reject_requires_reason_and_sets_status(db):
    candidate = make_candidate()
    save_candidates(db, [candidate], "run_1")
    db.commit()
    node = db.scalar(select(KnowledgeNode).where(KnowledgeNode.node_key == candidate.node_key))

    reject_node(db, node.id, "内容与原文不符", "tester")
    db.commit()

    assert db.get(KnowledgeNode, node.id).status == "REJECTED"
    task = db.scalar(select(ReviewTask).where(ReviewTask.node_id == node.id))
    assert task.reason == "内容与原文不符"


class FakeFetcher:
    def __init__(self, pages: dict[str, str]) -> None:
        self.pages = pages
        self.calls: list[str] = []

    def can_fetch(self, url: str) -> bool:  # noqa: ARG002
        return True

    def fetch(self, url: str) -> FetchResult:
        self.calls.append(url)
        if url not in self.pages:
            raise FetchError(f"HTTP 404 {url}")
        return FetchResult(
            url=url,
            status_code=200,
            text=self.pages[url],
            fetched_at="2026-10-26T00:00:00+00:00",
            from_cache=False,
            cache_path=Path("unused.html"),
        )


def fake_pages() -> dict[str, str]:
    index = """<html><head><title>PX4 Guide</title></head><body><article>
    <h1>PX4 Guide</h1>
    <p>PX4 is an open-source autopilot. Read the motors page and the battery page.</p>
    <a href="/main/en/motors.html">Motors</a>
    <a href="/main/en/battery.html">Battery</a>
    </article></body></html>"""
    motors = """<html><head><title>Motors | PX4</title></head><body><article>
    <h1>Motors</h1>
    <h2>Brushless Motors</h2>
    <p>The ESC drives the brushless motor by switching the three phase currents in sequence.</p>
    <p>The flight controller sends PWM signals to the ESC to control motor speed.</p>
    <p>PX4 supports many ESC and motor combinations for different airframes.</p>
    <h2>Wiring</h2>
    <p>Connect the motor phases to the ESC and keep the battery leads short.</p>
    <p>Calibration is required before the first flight with the power module.</p>
    <p>The telemetry radio reports ESC temperature to the ground station.</p>
    </article></body></html>"""
    battery = """<html><head><title>Battery | PX4</title></head><body><article>
    <h1>Battery</h1>
    <h2>Power</h2>
    <p>A battery powers the ESC and the power module measures voltage and current.</p>
    <p>The flight controller triggers failsafe when the battery voltage drops too low.</p>
    <p>PX4 warns the pilot through telemetry and the ground station buzzer.</p>
    </article></body></html>"""
    base = "https://docs.px4.io"
    return {
        f"{base}/main/en/": index,
        f"{base}/main/en/motors.html": motors,
        f"{base}/main/en/battery.html": battery,
    }


def test_pipeline_end_to_end_and_rerun_dedupes(db, tmp_path):
    fetcher = FakeFetcher(fake_pages())
    options = RunOptions(source="px4", limit=2, run_id="test-run", crawl_delay=0)

    summary = PipelineRunner(
        db,
        options,
        fetcher=fetcher,
        runs_dir=tmp_path / "runs",
        raw_dir=tmp_path / "raw",
    ).run()

    assert summary.status == "success"
    assert all(stage.status == "success" for stage in summary.stages.values())
    assert summary.stages["crawl"].count == 2
    assert summary.stages["structurize"].count >= 2
    assert summary.stages["store"].detail["created"] >= 2

    run_dir = tmp_path / "runs" / "test-run"
    for artifact in (
        "run.json",
        "raw/index.jsonl",
        "parsed.jsonl",
        "chunks.jsonl",
        "structured.jsonl",
        "validated.jsonl",
        "store.json",
    ):
        assert (run_dir / artifact).exists(), artifact

    nodes_after_first = db.scalar(select(func.count()).select_from(KnowledgeNode))
    raw_pages = db.scalar(select(func.count()).select_from(RawPage))
    assert nodes_after_first >= 2
    assert raw_pages >= 2
    assert all(
        node.status == "PENDING" for node in db.scalars(select(KnowledgeNode)).all()
    )

    rerun = PipelineRunner(
        db,
        RunOptions(source="px4", limit=2, run_id="test-run-2", crawl_delay=0),
        fetcher=FakeFetcher(fake_pages()),
        runs_dir=tmp_path / "runs",
        raw_dir=tmp_path / "raw",
    ).run()
    assert rerun.status == "success"
    assert rerun.stages["store"].detail["created"] == 0
    assert rerun.stages["validate"].detail["duplicate"] >= 1
    assert db.scalar(select(func.count()).select_from(KnowledgeNode)) == nodes_after_first


def test_run_can_resume_from_normalize(db, tmp_path):
    runner = PipelineRunner(
        db,
        RunOptions(source="px4", limit=2, run_id="resume-run", crawl_delay=0),
        fetcher=FakeFetcher(fake_pages()),
        runs_dir=tmp_path / "runs",
        raw_dir=tmp_path / "raw",
    )
    runner.run()

    resumed = PipelineRunner(
        db,
        RunOptions(source="px4", limit=2, run_id="resume-run", from_stage="normalize", crawl_delay=0),
        fetcher=FakeFetcher({}),
        runs_dir=tmp_path / "runs",
        raw_dir=tmp_path / "raw",
    ).run()

    assert resumed.status == "success"
    assert resumed.stages["crawl"].status == "success"
    assert resumed.stages["normalize"].count == runner.summary.stages["normalize"].count


def test_pipeline_without_previous_artifact_cannot_resume(db, tmp_path):
    runner = PipelineRunner(
        db,
        RunOptions(source="px4", limit=1, run_id="missing-run", from_stage="parse"),
        fetcher=FakeFetcher({}),
        runs_dir=tmp_path / "runs",
    )
    with pytest.raises(ValueError):
        runner.run()


def test_review_api_approve_publish_and_knowledge_visibility(client, db):
    node = KnowledgeNode(
        id="kn_review",
        node_key="hardware/motor/review",
        title="待审核知识点",
        category="HARDWARE",
        difficulty=2,
        content_markdown="待审核内容",
        source_url="https://docs.px4.io/main/en/motors.html",
        status="PENDING",
    )
    db.add(node)
    db.add(
        ReviewTask(
            id="rt_review",
            node_key=node.node_key,
            node_id=node.id,
            status="PENDING",
            warnings=["degraded_rule_structuring"],
            source_url=node.source_url,
        )
    )
    db.commit()

    listing = client.get("/api/pipeline/candidates")
    assert listing.status_code == 200
    assert listing.json()[0]["node_id"] == "kn_review"
    assert listing.json()[0]["review_status"] == "PENDING"

    assert client.post("/api/pipeline/candidates/kn_review/publish").status_code == 409

    approved = client.post(
        "/api/pipeline/candidates/kn_review/approve", json={"reviewer": "tester"}
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "APPROVED"

    published = client.post("/api/pipeline/candidates/kn_review/publish")
    assert published.status_code == 200
    assert published.json()["status"] == "PUBLISHED"

    knowledge = client.get("/api/knowledge")
    assert knowledge.status_code == 200
    assert any(item["id"] == "kn_review" for item in knowledge.json())


def test_batch_approve_only_auto_green(client, db):
    green = KnowledgeNode(
        id="kn_green",
        node_key="hardware/motor/green",
        title="自动校验全绿",
        category="HARDWARE",
        difficulty=1,
        content_markdown="内容",
        status="PENDING",
    )
    risky = KnowledgeNode(
        id="kn_risky",
        node_key="hardware/motor/risky",
        title="有告警",
        category="HARDWARE",
        difficulty=1,
        content_markdown="内容",
        status="PENDING",
    )
    degraded = KnowledgeNode(
        id="kn_degraded",
        node_key="hardware/motor/degraded",
        title="仅降级标记",
        category="HARDWARE",
        difficulty=1,
        content_markdown="内容",
        status="PENDING",
    )
    db.add_all([green, risky, degraded])
    db.add_all(
        [
            ReviewTask(id="rt_green", node_key=green.node_key, node_id=green.id, status="PENDING"),
            ReviewTask(
                id="rt_risky",
                node_key=risky.node_key,
                node_id=risky.id,
                status="PENDING",
                warnings=["content_too_short"],
            ),
            ReviewTask(
                id="rt_degraded",
                node_key=degraded.node_key,
                node_id=degraded.id,
                status="PENDING",
                warnings=["degraded_rule_structuring"],
            ),
        ]
    )
    db.commit()

    response = client.post("/api/pipeline/candidates/batch-approve")
    assert response.status_code == 200
    assert set(response.json()["node_ids"]) == {"kn_green", "kn_degraded"}
    assert db.get(KnowledgeNode, "kn_green").status == "APPROVED"
    assert db.get(KnowledgeNode, "kn_degraded").status == "APPROVED"
    assert db.get(KnowledgeNode, "kn_risky").status == "PENDING"


def test_review_api_rejects_with_reason(client, db):
    node = KnowledgeNode(
        id="kn_reject",
        node_key="hardware/motor/reject",
        title="待驳回",
        category="HARDWARE",
        difficulty=1,
        content_markdown="内容",
        status="PENDING",
    )
    db.add(node)
    db.add(ReviewTask(id="rt_reject", node_key=node.node_key, node_id=node.id, status="PENDING"))
    db.commit()

    response = client.post(
        "/api/pipeline/candidates/kn_reject/reject",
        json={"reason": "与原文不一致", "reviewer": "tester"},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "REJECTED"
    task = db.get(ReviewTask, "rt_reject")
    assert task.reason == "与原文不一致"

    assert client.get("/api/pipeline/candidates/kn_not_exist").status_code == 404


def test_save_raw_pages_upserts(db):
    from pipeline.models import RawPageRecord

    record = RawPageRecord(
        url="https://docs.px4.io/main/en/",
        source="px4",
        title="PX4 Guide",
        fetched_at="2026-10-26T00:00:00+00:00",
        content_hash="hash-1",
        raw_path="raw/hash-1.html",
        status="FETCHED",
    )
    save_raw_pages(db, "run_1", [record])
    db.commit()

    record.title = "PX4 Guide Updated"
    save_raw_pages(db, "run_2", [record])
    db.commit()

    assert db.scalar(select(func.count()).select_from(RawPage)) == 1
    page = db.scalar(select(RawPage))
    assert page.title == "PX4 Guide Updated"
    assert page.run_id == "run_2"
