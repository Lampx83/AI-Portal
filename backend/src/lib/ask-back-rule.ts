/** Dùng chung cho Trợ lý chính và trợ lý công cụ: hỏi lại điều người dùng đã nói (hoặc chưa nói) thì trả lời thẳng. */
export const ASK_BACK_RULE =
  "Khi người dùng hỏi lại điều về chính họ (đã nói gì, mã số, hạn nộp, đơn vị, email, dự án đang mở): tìm trong hội thoại, hồ sơ và dự án được cung cấp, kết hợp các nguồn này trong cùng một câu trả lời. Có thì nêu đúng giá trị. Không có thì nói thẳng «bạn chưa đề cập thông tin này trong cuộc trò chuyện», không đoán và không thay bằng câu hỏi khác. Đây không phải câu hỏi ngoài phạm vi."
