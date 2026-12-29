import { eq } from "drizzle-orm";
import { accountWrite, db } from "../src/db/index.ts";
import { noteFolders, noteTags, noteTagLinks, notes, user } from "../src/db/schema.ts";

const folders: [string, number | null][] = [
  ["Lập trình", null], ["Golang", 0], ["PostgreSQL", 0], ["System Design", 0],
  ["Công việc", null], ["Cuộc sống", null], ["Tiếng Trung", null],
];
const tags = ["backend", "sql", "phỏng vấn", "ý tưởng", "đọc lại", "hsk1"];
const samples: [string, string, number | null, number[]][] = [
  ["Goroutine và channel", "Channel truyền dữ liệu giữa các goroutine. Thử chạy ví dụ sau rồi bỏ từ khóa go để quan sát điều gì xảy ra.\n\nch := make(chan int)\ngo func() { ch <- 42 }()\nfmt.Println(<-ch)", 1, [0,2]],
  ["Ý tưởng cho cuối tuần", "Chụp một bộ ảnh đường phố lúc trời vừa sáng. Chọn 5 tấm kể lại hành trình từ nhà đến quán cà phê.", null, [3]],
  ["Đọc kế hoạch truy vấn trong PostgreSQL", "So sánh số dòng ước tính với số dòng thực tế. Thử cùng truy vấn trên dữ liệu nhỏ và lớn.\n\nEXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 42;", 2, [0,1,4]],
  ["Mẫu câu gọi món", "我要一杯咖啡。Mình muốn một ly cà phê.\n多少钱？Bao nhiêu tiền?\n谢谢！Cảm ơn!", 6, [5]],
  ["Cache-aside và cách xử lý khi dữ liệu trong cache đã cũ", "Đọc cache trước. Nếu chưa có, truy vấn database rồi lưu kết quả với TTL. Khi cập nhật bản ghi, cần nghĩ đến trường hợp hai yêu cầu chạy đồng thời.", 3, [0,2,4]],
  ["Trước buổi demo", "Kiểm tra tài khoản thử nghiệm.\nChuẩn bị dữ liệu cho luồng tạo đơn.\nQuay sẵn video ngắn để dự phòng.", 4, []],
  ["Thử pha V60", "15 g cà phê, 240 g nước. Lần tới thử xay thô hơn một nấc và ghi lại thời gian chảy.", 5, []],
  ["Middleware trong Gin", "Ghi lại thời gian trước và sau c.Next() để đo thời gian xử lý của các handler tiếp theo.", 1, [0]],
  ["Tìm hiểu tiếp", "Khi nào nên dùng hàng đợi thay vì gọi API trực tiếp?", null, [4]],
  ["Sau buổi review code", "Đưa ví dụ đầu vào và đầu ra vào mô tả PR. Tách thay đổi định dạng khỏi phần sửa logic để dễ đọc diff.", 4, [3]],
  ["Một chuyến đi ngắn", "Đà Lạt vào ngày thường. Mang áo khoác mỏng, ghé chợ sáng và dành một buổi đi bộ quanh hồ.", 5, [3]],
  ["索引 · Từ vựng công nghệ", "数据库 — cơ sở dữ liệu\n索引 — chỉ mục\n查询 — truy vấn", 6, [1,4]],
  ["Điều gì xảy ra khi hai request cùng tạo một đơn hàng?", "Dùng một khóa idempotency cho mỗi lần đặt hàng. Lưu khóa và kết quả trong cùng giao dịch, sau đó thử gửi lại yêu cầu.", 3, [0,2]],
  ["LEFT JOIN", "Giữ tất cả dòng bên trái, kể cả khi không có dòng khớp bên phải. Thử đặt điều kiện lọc vào ON rồi so sánh với WHERE.", 2, [1]],
  ["Bài tập đọc mã nguồn", "Chọn một hàm nhỏ, dự đoán kết quả trước khi chạy test rồi so sánh với hành vi thật.", 0, []],
];
const key = (n: number) => "a65221eb-01be-43f7-9783-" + String(n).padStart(12, "0");
try {
  const email = process.argv[2];
  const owners = await db.select({ id: user.id }).from(user).where(email ? eq(user.email, email) : undefined).limit(2);
  if (owners.length !== 1) throw Error("Specify one existing account by email");
  const userId = owners[0].id;
  const result = await accountWrite(userId, async tx => {
    const existing = await tx.select({id:notes.id}).from(notes).where(eq(notes.userId,userId));
    if (existing.some(row => samples.some((_, i) => row.id === key(i)))) return "Already seeded";
    const folderIds: string[] = [];
    for (const [name, parent] of folders) {
      const [row] = await tx.insert(noteFolders).values({userId, name, parentId: parent === null ? null : folderIds[parent] || null, sample:true})
        .onConflictDoNothing().returning({id:noteFolders.id});
      folderIds.push(row?.id ?? "");
    }
    const tagIds: string[] = [];
    for (const name of tags) {
      const [row] = await tx.insert(noteTags).values({userId, name, sample:true}).onConflictDoNothing().returning({id:noteTags.id});
      tagIds.push(row?.id ?? "");
    }
    await tx.insert(notes).values(samples.map(([title,body,folder],i) => {
      const date = new Date(Date.now() - i * 33_000_000);
      return {userId,id:key(i),title,body,folderId:folder === null ? null : folderIds[folder] || null,createdAt:date,updatedAt:date,sample:true};
    }));
    const links = samples.flatMap(([, , , indices],i) => indices.filter(j => tagIds[j]).map(j => ({userId,noteId:key(i),tagId:tagIds[j]})));
    if (links.length) await tx.insert(noteTagLinks).values(links);
    return {notes:samples.length,folders:folderIds.filter(Boolean).length,tags:tagIds.filter(Boolean).length};
  });
  console.log(result);
} finally {
  await db.$client.end();
}
