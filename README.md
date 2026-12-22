# QuizHub — Trang Web Trắc Nghiệm & Giải Thích Tức Thì

Trang web ôn tập trắc nghiệm chạy trực tiếp trên trình duyệt (không cần cài đặt Node.js hay server), tích hợp sẵn **Ngân Hàng 50 Câu Hỏi Trắc Nghiệm Brand Marketing** kèm đáp án và giải thích lý thuyết ngay sau khi chọn.

## Tính năng chính
- **Phản hồi tức thì**: Chọn đáp án xong hiển thị ngay kết quả **Đúng / Sai** và **Giải thích lý thuyết**.
- **Lọc theo học phần**: Chọn ôn tập toàn bộ 50 câu hoặc từng học phần riêng biệt (Phần I – V).
- **Xáo trộn thông minh**: Tùy chọn xáo trộn thứ tự câu hỏi và xáo trộn vị trí đáp án A, B, C, D.
- **Bảng điều hướng & Phím tắt**: Theo dõi tiến độ trực quan, dùng phím `A`–`D` để chọn nhanh và `←`/`→` để chuyển câu.
- **Tổng kết & Làm lại câu sai**: Thống kê tỷ lệ đúng theo từng học phần và cho phép làm lại riêng các câu trả lời sai.
- **Thi đấu nhiều người & Bảng xếp hạng**: Hỗ trợ thi đấu luân phiên trên cùng thiết bị hoặc chia sẻ **Mã đề thi (`QH-...`)** để bạn bè làm trên máy riêng và gộp **Mã kết quả (`QR-...`)** lên bảng xếp hạng (tính điểm theo số câu đúng + tốc độ hoàn thành).

## Cách bổ sung thêm bộ quiz mới

### Cách 1: Thêm trực tiếp trên giao diện web
1. Mở `index.html` trên trình duyệt.
2. Nhấn nút **+ Thêm bộ quiz** ở góc trên bên phải.
3. Tải file `.json` mẫu về hoặc nhấn **Điền dữ liệu mẫu**, chỉnh sửa câu hỏi rồi nhấn **Lưu bộ quiz**.

### Cách 2: Thêm file cố định vào thư mục `quizzes/`
1. Sao chép `quizzes/template.example.js` thành file mới (ví dụ `quizzes/digital-marketing.js`).
2. Điền thông tin bộ đề và danh sách câu hỏi theo đúng định dạng.
3. Mở `quizzes/manifest.js` và thêm đường dẫn file mới vào mảng `window.QUIZ_FILES`:
   ```js
   window.QUIZ_FILES = [
     "quizzes/brand-marketing.js",
     "quizzes/digital-marketing.js"
   ];
   ```
4. Tải lại trang `index.html`.
