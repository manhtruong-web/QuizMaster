import json
import os
import re
import sys
import zipfile
import unicodedata
from pathlib import PurePosixPath

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph


QUESTION_RE = re.compile(r"^\s*(?:Câu\s*)?(?:Q(?:uestion)?\s*)?(\d+)\s*[\.\):\-]\s*(.*)", re.I)
ANSWER_RE = re.compile(r"^\s*(?:[✓✔☑*]\s*)*([A-ZА-Я])\s*[.)－\-]\s*(?:[✓✔☑*]\s*)*(.*)", re.I)
KEY_RE = re.compile(r"(?:ĐÁP\s*ÁN|Đáp\s*án|Answer|Answers?|KEY)\s*:?\s*(.*)", re.I)
EXPLANATION_RE = re.compile(r"^\s*(?:Giải\s*thích(?:\s+đáp\s+án)?|Lời\s+giải|Explanation)\s*[:：]\s*(.*)$", re.I)
MARK_RE = re.compile(r"^[✓✔\*]\s*")


def normalize_text(value):
    if value is None:
        return ""
    text = str(value).replace("\ufeff", "").replace("\x00", "")
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"[^\S\r\n]+", " ", text)
    return text.strip()


def run_format(run):
    xml = run._r
    rpr = xml.rPr
    shd = rpr.find(qn("w:shd")) if rpr is not None else None
    highlight = rpr.find(qn("w:highlight")) if rpr is not None else None

    color = None
    try:
        if run.font.color and run.font.color.rgb:
            color = str(run.font.color.rgb).lower()
    except Exception:
        pass
    if not color and rpr is not None:
        color_node = rpr.find(qn("w:color"))
        if color_node is not None:
            color = color_node.get(qn("w:val"))

    highlight_value = highlight.get(qn("w:val")) if highlight is not None else None
    if not highlight_value:
        try:
            highlight_value = str(run.font.highlight_color).lower() if run.font.highlight_color else None
        except Exception:
            highlight_value = None

    shd_value = shd.get(qn("w:fill")) if shd is not None else None
    bold = run.bold
    underline = run.underline
    italic = run.italic
    try:
        if bold is None and run.style and run.style.element.rPr is not None:
            bold = run.style.element.rPr.find(qn("w:b")) is not None
        if underline is None and run.style and run.style.element.rPr is not None:
            underline = run.style.element.rPr.find(qn("w:u")) is not None
        if italic is None and run.style and run.style.element.rPr is not None:
            italic = run.style.element.rPr.find(qn("w:i")) is not None
    except Exception:
        pass
    return {
        "bold": bool(bold),
        "italic": bool(italic),
        "underline": bool(underline),
        "color": color,
        "highlight": highlight_value,
        "shd": shd_value,
        "mark": bool(re.search(r"[✓✔☑*]", run.text)),
    }


def paragraph_format(paragraph):
    scores = []
    texts = []
    for run in paragraph.runs:
        texts.append(run.text)
        scores.append(run_format(run))
    return normalize_text("".join(texts)), scores


def extract_media(doc, upload_dir):
    image_dir = os.path.join(upload_dir, "imports")
    os.makedirs(image_dir, mode=0o755, exist_ok=True)
    result = {}
    for rel in doc.part.rels.values():
        if "image" in rel.reltype:
            if not hasattr(rel, "target_part"):
                continue
            blob = rel.target_part.blob
            name = os.path.basename(PurePosixPath(rel.target_part.partname).name)
            unique = f"{len(result)+1}-{name}"
            path = os.path.join(image_dir, unique)
            with open(path, "wb") as f:
                f.write(blob)
            result[rel.rId] = f"/uploads/imports/{unique}"
    return result


def answer_format_score(answer_runs):
    explicit = 0
    if not answer_runs:
        return 0
    for fmt in answer_runs:
        if fmt["mark"]:
            explicit += 4
        if fmt["highlight"] or fmt["shd"]:
            explicit += 3
        if fmt["color"] and fmt["color"] not in ("000000", "00000000", "auto", "black"):
            explicit += 2
        if fmt["bold"] and fmt["underline"]:
            explicit += 2
        elif fmt["bold"] or fmt["underline"]:
            explicit += 2
    return explicit


def parse_answer_list(text):
    matches = re.findall(r"\b([A-ZА-Я])\b", text.upper(), re.I)
    if matches:
        return [x.upper() for x in matches]
    return [x.upper() for x in re.findall(r"\b[A-ZА-Я]\b", text.upper())]


def iter_block_items(document):
    body = document.element.body
    for child in body.iterchildren():
        if child.tag == qn("w:p"):
            yield Paragraph(child, document)
        elif child.tag == qn("w:tbl"):
            yield Table(child, document)


def table_paragraphs(table):
    for row in table.rows:
        for cell in row.cells:
            yield from cell.paragraphs


OPTION_BOUNDARY_RE = re.compile(
    r"(?:^|[\s✓✔☑*])([A-E])\s*[.)－\-]\s*",
    re.I,
)


def split_option_segments(text):
    text = normalize_text(text)
    matches = list(OPTION_BOUNDARY_RE.finditer(text))
    if not matches:
        return text, []
    segments = []
    for i, match in enumerate(matches):
        start = match.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        content = text[start:end]
        content = re.sub(r"^[\s✓✔☑*]+", "", content)
        content = re.sub(r"[\s✓✔☑*]+$", "", content)
        content = content.replace("✓", "").replace("✔", "").replace("☑", "")
        content = re.sub(r"\s+", " ", content).strip()
        segments.append((match.group(1).upper(), content))
    prefix_end = matches[0].start()
    prefix = re.sub(r"[✓✔☑*]+$", "", text[:prefix_end]).strip()
    prefix = re.sub(r"^[✓✔☑*]+", "", prefix).strip()
    return prefix, segments


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"error": "Thiếu tham số file Word hoặc thư mục upload."}))
        sys.exit(2)

    docx_path = sys.argv[1]
    upload_dir = sys.argv[2]
    if not zipfile.is_zipfile(docx_path):
        print(json.dumps({"error": "Tệp không phải DOCX hợp lệ."}))
        sys.exit(1)
    try:
        doc = Document(docx_path)
    except Exception as exc:
        print(json.dumps({"error": f"Không đọc được file Word: {exc}"}))
        sys.exit(1)

    media = extract_media(doc, upload_dir)
    paragraphs = []
    for block in iter_block_items(doc):
        if isinstance(block, Table):
            for paragraph in table_paragraphs(block):
                text, runs = paragraph_format(paragraph)
                if text.strip():
                    paragraphs.append((text.strip(), runs))
        else:
            text, runs = paragraph_format(block)
            if text.strip():
                paragraphs.append((text.strip(), runs))

    text_key_map = {}
    end_notes = []
    for text, _ in paragraphs:
        m = KEY_RE.search(text)
        if m:
            value = m.group(1)
            end_notes.append(text)
            inline_numbers = re.findall(r"(\d+)\s*[.:\-]\s*([A-ZА-Я](?:\s*[,\-/]\s*[A-ZА-Я])*)", value, re.I)
            if inline_numbers:
                for number, answers in inline_numbers:
                    text_key_map[int(number)] = parse_answer_list(answers)
            elif re.match(r"^\s*([A-ZА-Я](?:\s*[,\-/]\s*[A-ZА-Я])*)\s*$", value, re.I):
                continue
        for number_key in re.finditer(r"^\s*(\d+)\s*[.:\-]\s*([A-ZА-Я](?:\s*[,\-/]\s*[A-ZА-Я])*)", text, re.I):
            number = int(number_key.group(1))
            text_key_map[number] = parse_answer_list(number_key.group(2))

    questions = []
    current = None
    for text, runs in paragraphs:
        key_match = KEY_RE.search(text)
        if key_match and current:
            text_key_map[current["number"]] = parse_answer_list(key_match.group(1))
            continue
        number_match = QUESTION_RE.match(text)
        if number_match:
            if current:
                questions.append(current)
            number = int(number_match.group(1))
            raw_content = normalize_text(number_match.group(2))
            inline_prefix, inline_options = split_option_segments(raw_content)
            content = inline_prefix
            current = {
                "number": number,
                "content": content,
                "answers": [],
                "_formats": [],
                "type": "single",
                "correct": [],
                "status": "unidentified",
                "warning": "",
                "explanation": "",
                "_in_explanation": False,
            }
            for label, option_text in inline_options:
                if option_text:
                    marked = bool(re.search(r"[✓✔☑]", raw_content[max(0, raw_content.find(option_text)-2):raw_content.find(option_text)+len(option_text)+2]))
                    current["answers"].append({"label": label, "content": option_text, "isCorrect": False})
                    current["_formats"].append(answer_format_score(runs) + (4 if marked else 0))
            continue
        inline_prefix, inline_options = split_option_segments(text)
        if inline_options and current:
            for label, option_text in inline_options:
                marked = bool(re.search(r"[✓✔☑]", text))
                if option_text:
                    current["answers"].append({"label": label, "content": option_text, "isCorrect": False})
                    current["_formats"].append(answer_format_score(runs) + (4 if marked else 0))
            continue
        if not current:
            if text and not KEY_RE.search(text):
                current = {
                    "number": len(questions) + 1,
                    "content": normalize_text(text),
                    "answers": [],
                    "_formats": [],
                    "type": "single",
                    "correct": [],
                    "status": "unidentified",
                    "warning": "",
                    "explanation": "",
                    "_in_explanation": False,
                }
            continue
        explanation_match = EXPLANATION_RE.match(text)
        if current and explanation_match:
            current["_in_explanation"] = True
            current["explanation"] = normalize_text(explanation_match.group(1))
            continue
        if current and current["_in_explanation"]:
            current["explanation"] = normalize_text(current["explanation"] + "\n" + text)
            continue
        answer_match = ANSWER_RE.match(text)
        if answer_match and current:
            label = answer_match.group(1).upper()
            content = normalize_text(answer_match.group(2))
            content = re.sub(r"^[✓✔☑*]\s*", "", content).strip()
            content = content.replace("✓", "").replace("✔", "").replace("☑", "").strip()
            mark_score = answer_format_score(runs)
            marker_answer = re.search(r"[✓✔*]\s*([A-ZА-Я])\s*[.)\-]\s*(.*)$", content, re.I)
            if marker_answer:
                marker_start = marker_answer.start()
                trailing_label = marker_answer.group(1).upper()
                trailing_content = marker_answer.group(2).strip()
                content = content[:marker_start].strip()
                current["answers"].append({"label": label, "content": content, "isCorrect": False})
                current["_formats"].append(0)
                current["answers"].append({"label": trailing_label, "content": trailing_content, "isCorrect": False})
                current["_formats"].append(answer_format_score(runs))
                continue
            current["answers"].append({"label": label, "content": content, "isCorrect": False})
            current["_formats"].append(mark_score)
            continue
        if current and not current["answers"]:
            current["content"] = (current["content"] + "\n" + text).strip()
        elif current:
            current["answers"][-1]["content"] = (current["answers"][-1]["content"] + " " + text).strip()
    if current:
        questions.append(current)

    for q in questions:
        key = text_key_map.get(q["number"], [])
        if len(q["answers"]) == 0:
            q["type"] = "essay"
            q["status"] = "identified"
            q["correct"] = []
            continue

        formatted = [i for i, score in enumerate(q["_formats"]) if score >= 2]
        if key:
            labels = {a["label"]: i for i, a in enumerate(q["answers"])}
            q["correct"] = [labels[x] for x in key if x in labels]
            q["status"] = "identified"
            if formatted and set(formatted) != set(q["correct"]):
                q["warning"] = "Có mâu thuẫn giữa đáp án ghi rõ và định dạng Word."
            elif formatted:
                q["warning"] = "Đáp án được xác nhận từ văn bản và định dạng Word."
            else:
                q["warning"] = "Đáp án được nhận diện từ văn bản."
        elif formatted:
            scores = q["_formats"]
            max_score = max(scores) if scores else 0
            strongest = [i for i, score in enumerate(scores) if score == max_score and score >= 2]
            if len(strongest) == 1:
                q["correct"] = strongest
                q["status"] = "identified"
                q["warning"] = "Đáp án được nhận diện từ định dạng Word."
            elif len(strongest) > 1:
                q["correct"] = strongest
                q["status"] = "needs_review"
                q["warning"] = "Nhiều phương án có dấu hiệu định dạng giống nhau."
        elif any(a["content"].lower() in ("đúng", "đúng", "true") or
                 a["content"].lower() in ("sai", "false") for a in q["answers"]):
            q["type"] = "true_false"
            q["status"] = "unidentified"
            q["warning"] = "Câu đúng/sai chưa xác định đáp án."
        else:
            q["status"] = "unidentified"
            q["warning"] = "Chưa xác định được đáp án."

        if len(q["correct"]) > 1:
            q["type"] = "multiple"
        elif q["type"] != "essay" and len(q["correct"]) == 1:
            q["type"] = "true_false" if len(q["answers"]) == 2 and all(
                a["content"].lower() in ("đúng", "sai", "true", "false") for a in q["answers"]
            ) else "single"

        for i, answer in enumerate(q["answers"]):
            answer["isCorrect"] = i in q["correct"]

    for q in questions:
        q.pop("_formats", None)
        q.pop("_in_explanation", None)

    if not questions:
        print(json.dumps({"error": "Không tìm thấy câu hỏi có định dạng hợp lệ trong file Word."}))
        sys.exit(1)

    print(json.dumps({
        "questions": questions,
        "images": media,
        "warnings": [q["warning"] for q in questions if q["warning"]],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
