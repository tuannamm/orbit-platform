import { eq } from "drizzle-orm";
import { accountWrite, db } from "../src/db/index.ts";
import { journalEntries, user } from "../src/db/schema.ts";
import { localDate } from "../src/lib/tasks.ts";
import { addDays } from "../src/lib/schedule.ts";

const samples: [number, number | null, string, boolean?][] = [
  [1, 4, "Sáng nay ghé quán cà phê đầu hẻm. Anh chủ vẫn nhớ mình uống ít đá.\n\nNgồi cạnh cửa sổ đọc hết chương cuối, đến lúc ngẩng lên thì trời đã tạnh.", true],
  [2, 3, "Dọn lại góc làm việc. Tìm thấy tấm vé tàu cũ trong ngăn kéo."],
  [3, 5, "Chạy trọn 5 km lần đầu tiên! Đoạn cuối hơi đuối nhưng vẫn còn sức đi bộ về mua bánh mì.", true],
  [4, 2, "Họp liên tục từ sáng. Tối nay tắt máy sớm, để mai tính tiếp."],
  [6, 4, "Thử nấu mì với nấm và trứng lòng đào. Lần sau giảm một thìa nước tương."],
  [7, 3, "Ghi lại vài ví dụ về transaction trong PostgreSQL. Tự gõ lại từ đầu dễ hiểu hơn hẳn."],
  [8, 5, "Cả nhà ăn cơm đông đủ. Ba kể lại chuyện lần đầu đi xe máy vào thành phố. Nghe bao nhiêu lần vẫn buồn cười.", true],
  [9, null, "Mua thêm một chậu hương thảo để ngoài ban công."],
  [10, 1, "Mất ngủ. Hôm nay chỉ muốn nghỉ một chút."],
  [12, 3, "Trời mưa cả chiều. Pha trà, nghe lại album cũ và sửa vài lỗi nhỏ."],
  [13, 4, "Học xong phần middleware của Gin. Ví dụ ngắn nhất lại là ví dụ mình nhớ lâu nhất."],
  [14, 5, "Đạp xe dọc bờ sông lúc sáu giờ. Mặt nước phẳng lặng, nắng vừa lên khỏi những tòa nhà phía bên kia.\n\nMuốn quay lại đây cùng bạn bè vào cuối tuần.", true],
  [15, 4, "Cà phê với bạn cũ, ngồi nói chuyện đến khi quán đóng cửa."],
  [16, 2, "Kẹt xe gần một tiếng. Về đến nhà thì hết cả hứng nấu ăn."],
  [18, 3, "Đổi vị trí bàn làm việc để có thêm ánh sáng tự nhiên."],
  [19, 4, "Đọc được mười trang sách trước khi ngủ."],
  [20, 5, "Đã tìm ra nguyên nhân khiến bài kiểm thử lúc được lúc không. Hóa ra hai ca dùng chung dữ liệu.", true],
  [21, 3, "Đi chợ sớm. Mùa này xoài ngon quá."],
  [22, 4, "Lần đầu thử pha cà phê bằng phễu giấy. Hơi nhạt nhưng thơm."],
  [24, 2, "Quên mang ô, ướt hết cả giày."],
  [25, 4, "Tối đi bộ một vòng công viên, thấy người nhẹ hẳn."],
  [26, null, "Ghi lại tên mấy cuốn sách được bạn giới thiệu."],
  [27, 5, "Đi xem nhạc sống. Bài cuối cả khán phòng cùng hát.", true],
  [28, 3, "Học được vài câu tiếng Trung để gọi món. Cần luyện thanh điệu thêm."],
  [30, 4, "Gọi điện về nhà. Mẹ khoe cây ổi đã ra trái."],
  [31, 2, "Cố làm ba việc cùng lúc nên chẳng việc nào xong. Mai thử chọn một việc trước."],
  [32, 4, "Sắp xếp lại ảnh chuyến đi biển."],
  [33, 5, "Đón bình minh trên bãi cát. Đôi dép bị sóng cuốn đi một chiếc rồi lại trôi về.", true],
  [35, 3, "Tối nay ngồi lên danh sách đồ cần mang cho chuyến đi."],
  [36, 4, "Thực hành viết API với Go và chạy thử trên máy."],
  [37, 2, "Mệt vì ngủ muộn. Đặt điện thoại ra khỏi phòng ngủ."],
  [39, 4, "Bánh chuối lần này nở đều. Ghi lại công thức trước khi quên."],
  [40, 3, "Một ngày bình thường. Giặt đồ và thay ga giường."],
  [41, 5, "Hoàn thành bài thuyết trình. Phần hỏi đáp vui hơn mình tưởng.", true],
  [43, 4, "Cà phê sáng và một vài dòng ghi chú trước giờ làm."],
];

try {
  const email = process.argv[2];
  const owners = await db.select({ id: user.id }).from(user).where(email ? eq(user.email, email) : undefined).limit(2);
  if (owners.length !== 1) throw Error("Specify one existing account by email");
  const userId = owners[0].id;
  const today = localDate();
  const rows = await accountWrite(userId, tx => tx.insert(journalEntries)
    .values(samples.map(([offset, mood, body, favorite = false]) => ({
      userId, day: addDays(today, -offset), mood, body, favorite, revision: 1, sample: true,
    }))).onConflictDoNothing().returning({ day: journalEntries.day, favorite: journalEntries.favorite }));
  console.log({ today, inserted: rows.length, favorites: rows.filter(r => r.favorite).length, skipped: samples.length - rows.length });
} finally {
  await db.$client.end();
}
