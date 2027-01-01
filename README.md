# Ôn tập đa môn — TTHCM · LSĐ · KTCT

Web ôn trắc nghiệm theo môn/chương: flashcard chấm đúng/sai ngay, trắc
nghiệm chấm điểm (kiểu Moodle, có hẹn giờ và gắn cờ), đống đúng/sai,
tiến độ theo môn/chương, bấm giờ. Ba môn có sẵn khung: Tư tưởng Hồ Chí
Minh, Lịch sử Đảng, Kinh tế chính trị — thêm môn mới và nạp câu hỏi ngay
trong app, không cần sửa code.

## Chạy local

```bash
npm install
npm run dev        # mở địa chỉ Vite in ra, thường http://localhost:5173
```

Build bản tĩnh:

```bash
npm run build      # ra thư mục dist/
npm run preview    # xem thử bản build
```

Không có npm thì dùng bun: `bun install && bun run dev`.

## Dữ liệu câu hỏi (quan trọng)

Repo này **chỉ chứa code và dữ liệu mẫu trống** (`data-sample/`). Dữ liệu
câu hỏi thật không nằm trong git:

- App đọc dữ liệu lúc chạy từ `public/private-data/`:
  `deck-data.json`, `faculty87-data.json`, `exam40-data.json`,
  `deche40-data.json` (định dạng xem các file `*.sample.json` tương ứng).
- Thư mục `public/private-data/` đã nằm trong `.gitignore`: đặt file dữ
  liệu thật vào đó để học local, git sẽ không commit và không public.
- Không có file dữ liệu thì app vẫn chạy: các môn trống, nạp câu hỏi
  bằng màn "Nạp câu hỏi" trong từng môn (dán JSON theo mẫu
  `data-sample/import-questions.sample.json`, chọn file, hoặc thêm từng
  câu).
- Tiến độ học, thống kê đúng/sai, câu đã nạp và môn tự thêm lưu trong
  `localStorage` của trình duyệt trên máy của bạn.

## Cấu trúc

- `src/App.tsx` — khung chính, chọn môn, trang danh sách bài tập theo môn
- `src/GenericSubject.tsx` — học/thi/đống đúng-sai/nạp dữ liệu cho môn thường
- `src/ExamMode.tsx` — thi trắc nghiệm kiểu Moodle
- `src/ReviewMode.tsx` — ôn lại câu sai/đúng/gắn sao
- `src/TimerMode.tsx` — bấm giờ
- `src/api.ts` — lớp dữ liệu local (localStorage + file `private-data/`)
- `data-sample/` — dữ liệu mẫu trống và mẫu JSON nạp câu hỏi

> Lưu ý: `npm run build` chép cả `public/private-data/` vào `dist/` để chạy
> local đủ dữ liệu. **Không** deploy thư mục `dist/` đó lên public nếu trong
> đó có dữ liệu thật — muốn deploy public thì build khi `public/private-data/`
> trống (hoặc xoá `dist/private-data/` trước khi deploy).
