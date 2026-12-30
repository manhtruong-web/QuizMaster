# QuizMaster

Ứng dụng thi trắc nghiệm trực tuyến gồm 3 nhóm chức năng: ngân hàng câu hỏi, quản lý đề thi, thi trực tuyến.

## Yêu cầu
- Node.js 20+
- SQL Server (Express/Developer đều được)
- SQL Server Authentication hoặc Windows Authentication thông qua cấu hình `DB_USER`/`DB_PASSWORD` (mẫu dưới dùng SQL Authentication).

## 1. Tạo database
Chọn database `QuizMasterDB` trong SQL Server Management Studio rồi chạy `database/schema.sql`.
Schema này chỉ tạo bảng còn thiếu, không xóa bảng hoặc dữ liệu hiện có. Các cột bổ sung được cập nhật bởi backend khi kết nối.

## 2. Chạy backend
```bash
cd backend
copy .env.example .env
npm install
npm run dev
```
Sửa `.env` theo SQL Server của bạn. Backend mặc định `http://localhost:5000`.

## 3. Chạy frontend
Mở terminal khác:
```bash
cd frontend
npm install
npm run dev
```
Mở URL Vite in ra (thường là http://localhost:5173).

## Tài khoản
Tạo tài khoản giáo viên/học sinh qua API `POST /api/auth/register`. Đây là bản khởi tạo để chạy local; khi triển khai thật cần bổ sung xác minh email, giới hạn đăng nhập và HTTPS.

## API chính
- `POST /api/auth/register`, `POST /api/auth/login`
- `GET/POST/PUT/DELETE /api/subjects`
- `GET/POST/PUT/DELETE /api/questions` (kèm answers)
- `GET/POST/GET/DELETE /api/exams`
- `GET /api/exams/code/:code`
- `POST /api/attempts/start`
- `PUT /api/attempts/:id/answer`
- `POST /api/attempts/:id/submit`
- `GET /api/attempts/:id/result`

## Lưu ý
- Đáp án đúng chỉ được backend sử dụng để chấm; API lấy đề không gửi `isCorrect` xuống trình duyệt.
- Timer được kiểm tra lại ở backend khi lưu/nộp bài; không phụ thuộc đồng hồ phía trình duyệt.
- Tệp ảnh câu hỏi được lưu trong `backend/uploads`.
- Đây là bộ khung ứng dụng chạy được để phát triển tiếp; trước khi dùng thi thật cần kiểm thử tải, sao lưu DB, HTTPS và rà soát bảo mật.

## Chạy trong mạng Wi-Fi/LAN

Chạy một lần bằng script:

```bat
start-lan.bat
```

Script tự hiển thị địa chỉ LAN và mở Backend/Frontend.

- Frontend: `http://<LAN-IP>:5173`
- Backend: `http://<LAN-IP>:5000`
- Truy cập thử: `http://<LAN-IP>:5000/api/health`

Nếu IP máy chủ thay đổi, mở lại script để đọc IP mới. Frontend tự dùng hostname/IP đang mở trình duyệt để gọi Backend, không dùng `localhost` khi truy cập từ điện thoại.

Backend lắng nghe trên `0.0.0.0:5000`. CORS chỉ cho phép localhost và địa chỉ mạng LAN private.

Nếu Windows Firewall chặn, chạy với quyền Administrator:

```bat
add-lan-firewall.bat
```

Biến môi trường Frontend tùy chọn:

```text
frontend/.env
VITE_API_PORT=5000
# VITE_API_ORIGIN=http://192.168.1.10:5000
```

Nếu chỉ truy cập localhost, `VITE_API_ORIGIN` có thể để trống.

## Chỉnh sửa đề thi và hai chế độ làm bài

- Trang quản lý đề thi có nút **Sửa** để đổi tên, môn học, thời gian, thứ tự, điểm từng câu, phương án, đáp án đúng, hình ảnh và giải thích.
- Khi tạo hoặc sửa đề, chọn **Luyện tập** để hiện phản hồi xanh/đỏ ngay khi học sinh chọn đáp án.
- Chọn **Thi chính thức** để ẩn đáp án đúng trong lúc làm bài.
- Chế độ thi có tùy chọn công bố đáp án sau khi nộp bài.
- Chạy `database/migration_exam_edit_modes.sql` một lần nếu database đã tồn tại để thêm giải thích, chế độ đề thi, công bố đáp án và điểm từng câu.

## Import câu hỏi từ Word
Trang `http://localhost:5173/questions/import` cho phép giáo viên tải file `.docx`, xem trước, chỉnh sửa và lưu câu hỏi vào ngân hàng.

Backend nhận file tại `POST /api/questions/import/analyze`, sau đó module Python `backend/src/import_word.py` đọc văn bản và định dạng trong DOCX bằng `python-docx`.

Hỗ trợ:
- Câu đánh số `Câu 1.`, `1.`, `1)` và phương án `A.`, `B)`, `A-`.
- Câu trắc nghiệm, đúng/sai, tự luận và nhiều đáp án đúng.
- In đậm, gạch chân, màu chữ, highlight, shd, ký hiệu ✓/✔/*.
- Đáp án ghi ngay sau câu hoặc ở dòng `Đáp án: A`.
- Danh sách đáp án cuối tài liệu dạng `1.A 2.C 3.B`.
- Bảng Word theo thứ tự nội dung.

Python 3.12:
```bash
python -m pip install python-docx
```

Nếu database đã tồn tại, chạy `database/migration_question_type.sql` bằng SQL Server Management Studio để thêm `QuestionType`, bảng `Topics` và khóa `TopicId`.

API lưu import:
```text
POST /api/questions/import/save
Authorization: Bearer <token>
{
  "subjectId": 1,
  "allowUnidentified": false,
  "questions": []
}
```

## Chuẩn bị triển khai cloud

- Mã nguồn frontend nằm trong `QuizMaster/frontend`; đặt thư mục này làm Root Directory của Vercel và khai báo `VITE_API_ORIGIN` bằng URL Render của backend.
- Backend chạy bằng Docker từ `QuizMaster/backend/Dockerfile`. Docker image cài Node.js và Python cùng `python-docx` để giữ chức năng nhập Word.
- Render cần các biến `DB_SERVER`, `DB_USER`, `DB_PASSWORD`, `CLIENT_ORIGIN`; đặt `DB_ENCRYPT=true`, `DB_TRUST_CERT=false`. Không đưa giá trị bí mật vào Git.
- Azure SQL Database giữ nguyên T-SQL hiện tại. Khi tạo database miễn phí, chọn hành vi tự tạm dừng khi hết hạn mức miễn phí để tránh phát sinh phí. Tạo database cloud mới rồi nhập dữ liệu có sao lưu từ SQL Server local; không ghi đè database hiện tại.
- Ảnh câu hỏi và ảnh trích từ Word được lưu vào bảng `StoredFiles` để còn nguyên sau khi Render khởi động lại. Cài `database/migration_persist_uploads.sql` trên database đã chạy từ trước.
- Trước khi chuyển dữ liệu, tạo bản sao cục bộ bằng `cd QuizMaster/backend` rồi `node scripts/migrateDatabase.js export`. Tệp được ghi trong `.local-backups/` ở thư mục gốc repository và bị Git bỏ qua. Nhập vào database cloud mới bằng `node scripts/migrateDatabase.js import ../../.local-backups/<tên-tệp-sao-lưu>` sau khi đặt `TARGET_DB_SERVER`, `TARGET_DB_NAME`, `TARGET_DB_USER`, `TARGET_DB_PASSWORD`, `TARGET_DB_ENCRYPT=true` và `TARGET_DB_TRUST_CERT=false` trong `backend/.env`. Lệnh nhập từ chối database đích đã có dữ liệu.
- Render Free có thể ngủ khi không có truy cập; lần mở đầu có thể chờ khoảng một phút. Vercel Hobby chỉ dành cho dự án cá nhân/phi thương mại.
- Blueprint Render nằm ở `render.yaml`; Vercel SPA rewrite nằm ở `QuizMaster/frontend/vercel.json`.
