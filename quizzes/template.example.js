// Mẫu file bộ câu hỏi mới.
// Sao chép file này, đổi tên (ví dụ: quizzes/digital-marketing.js),
// điền câu hỏi rồi thêm "quizzes/digital-marketing.js" vào quizzes/manifest.js

window.QUIZ_SETS = window.QUIZ_SETS || [];

window.QUIZ_SETS.push({
  id: "ten-bo-quiz-khong-dau",
  title: "Tên bộ câu hỏi của bạn",
  subtitle: "Mô tả ngắn gọn về nội dung hoặc giáo trình",
  category: "Chuyên ngành",
  author: "Tên tác giả / Bộ môn",
  questions: [
    {
      id: 1,
      section: "Phần I: Tên học phần hoặc chương",
      question: "Nội dung câu hỏi số 1?",
      options: {
        A: "Lựa chọn A",
        B: "Lựa chọn B",
        C: "Lựa chọn C",
        D: "Lựa chọn D"
      },
      answer: "B",
      explanation: "Giải thích lý do vì sao B là đáp án đúng."
    }
  ]
});
