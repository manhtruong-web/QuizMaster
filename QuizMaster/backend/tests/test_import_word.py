import json
import subprocess
import tempfile
import unicodedata
from pathlib import Path

from docx import Document


ROOT = Path(__file__).resolve().parents[1]
PARSER = ROOT / "src" / "import_word.py"
UPLOADS = ROOT / "uploads"


def run_parser(docx_path):
    result = subprocess.run(
        ["python", str(PARSER), str(docx_path), str(UPLOADS)],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    payload = json.loads(result.stdout)
    assert result.returncode == 0, payload
    return payload


def test_mixed_font_unicode_and_marked_option():
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "mixed.docx"
        doc = Document()
        paragraph = doc.add_paragraph()
        run = paragraph.add_run("Điểm khác nhau cơ bản ")
        run.font.name = "Times New Roman"
        run = paragraph.add_run("giữa tìm kiếm mù và tìm kiếm kinh nghiệm ")
        run.font.name = "Arial"
        run = paragraph.add_run("là gì?")
        run.font.name = "Calibri"
        doc.add_paragraph("A. Tìm kiếm mù bắt buộc có hàm heuristic.")
        doc.add_paragraph("B. Tìm kiếm mù chỉ áp dụng cho trò chơi đối kháng.")
        p = doc.add_paragraph()
        p.add_run("C. ").bold = True
        p.add_run("Tìm kiếm kinh nghiệm không xét trạng thái.")
        p = doc.add_paragraph()
        r = p.add_run("✓ D. Kết quả được định hướng bởi hàm đánh giá.")
        r.bold = True
        doc.save(path)

        payload = run_parser(path)
        question = payload["questions"][0]

        assert question["content"] == "Điểm khác nhau cơ bản giữa tìm kiếm mù và tìm kiếm kinh nghiệm là gì?"
        assert [answer["label"] for answer in question["answers"]] == ["A", "B", "C", "D"]
        assert "✓" not in question["content"]
        assert unicodedata.is_normalized("NFC", question["content"])


def test_question_and_options_on_same_line():
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "same_line.docx"
        doc = Document()
        doc.add_paragraph(
            "Câu 3. Thủ đô của Việt Nam là gì? ✓ A. Đà Nẵng B. Hà Nội C. Huế D. Hải Phòng"
        )
        doc.save(path)

        payload = run_parser(path)
        question = payload["questions"][0]
        assert question["content"] == "Thủ đô của Việt Nam là gì?"
        assert [answer["label"] for answer in question["answers"]] == ["A", "B", "C", "D"]
        assert question["answers"][1]["content"] == "Hà Nội"


def test_explanation_is_kept_separate_from_last_answer():
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "explanation.docx"
        doc = Document()
        doc.add_paragraph("Câu 20. Trong logic mệnh đề, mỗi mệnh đề cơ bản có thể nhận những giá trị nào?")
        doc.add_paragraph("A. Số nguyên bất kỳ")
        doc.add_paragraph("B. Một chuỗi ký tự tự do")
        doc.add_paragraph("C. Giá trị đúng hoặc sai")
        doc.add_paragraph("D. Một giá trị xác suất bắt buộc")
        p = doc.add_paragraph()
        p.add_run("Giải thích: ").italic = True
        p.add_run("Mệnh đề là phát biểu chỉ nhận một trong hai giá trị: đúng hoặc sai.").italic = True
        doc.add_paragraph("Đây là phần giải thích tiếp tục ở đoạn sau.")
        doc.add_paragraph("Câu 21. Câu hỏi kế tiếp?")
        doc.add_paragraph("A. Có")
        doc.add_paragraph("B. Không")
        doc.save(path)

        payload = run_parser(path)
        question = payload["questions"][0]

        assert question["explanation"] == (
            "Mệnh đề là phát biểu chỉ nhận một trong hai giá trị: đúng hoặc sai.\n"
            "Đây là phần giải thích tiếp tục ở đoạn sau."
        )
        assert question["answers"][-1]["content"] == "Một giá trị xác suất bắt buộc"
        assert payload["questions"][1]["explanation"] == ""
