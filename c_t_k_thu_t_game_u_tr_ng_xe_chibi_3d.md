# ĐẶC TẢ KỸ THUẬT GAME: CHIBI CAR ARENA 3D (ĐẤU TRƯỜNG XE CHIBI)

> **Hướng dẫn dành cho AI Agent (Antigravity):**
> Đây là tài liệu thiết kế và kỹ thuật đầy đủ để xây dựng một tựa game Web 3D chạy mượt mà trên trình duyệt. Toàn bộ mô hình 3D, họa tiết (texture) và âm thanh **PHẢI được tạo bằng code (Procedural)** — tuyệt đối không tải file `.glb`, `.obj`, `.png` hay `.mp3` từ bên ngoài để đảm bảo nhẹ, không lỗi đường dẫn và dễ tinh chỉnh.

---

## 1. TỔNG QUAN & CÔNG NGHỆ (TECH STACK)

* **Thể loại:** Đấu trường xe sinh tồn / hỗn chiến 3D góc nhìn nghiêng từ trên xuống (3D Chibi Car Battle Arena).
* **Nền tảng:** Trình duyệt Web (PC, chạy mượt 60 FPS ngay cả trên GPU tích hợp).
* **Công nghệ cốt lõi:**
  * **Build tool:** Vite + TypeScript.
  * **3D Engine:** Three.js (`three`, `@types/three`, `EffectComposer`, `RenderPass`, `UnrealBloomPass`).
  * **Âm thanh:** Web Audio API (tổng hợp âm thanh thuần bằng code).
  * **UI/HUD:** HTML5 + CSS hiện đại (Glassmorphism/Cartoon UI sắc nét, đè lên canvas WebGL).

### Cấu trúc thư mục bắt buộc
```text
src/
├── main.ts                  # Điểm khởi chạy, vòng lặp game (requestAnimationFrame)
├── config/
│   └── constants.ts         # Thông số sân, xe, vũ khí, bẫy, cân bằng game
├── models/
│   ├── chibiCars.ts         # Dựng 4 dòng xe chibi bằng Procedural Geometry
│   ├── textures.ts          # Tạo CanvasTexture (cỏ sọc, số hiệu xe, vạch sân, màn hình LED)
│   └── props.ts             # Cột đệm pinball, bệ lò xo, thùng quà, bánh răng XP, khán giả
├── scene/
│   ├── arena.ts             # Sân bóng bo góc, khán đài, 4 trụ đèn pha, bảng LED
│   ├── lighting.ts          # Ánh sáng, đổ bóng mềm, Fog, UnrealBloomPass
│   └── particles.ts         # Hệ thống hạt: khói drift, tia lửa, vụ nổ ốc vít/lò xo
├── game/
│   ├── physics.ts           # Vật lý lái arcade, drift, va chạm hình tròn/OBB, lực đẩy (knockback)
│   ├── weapons.ts           # Hệ thống đạn, tên lửa, lưỡi cưa, laser, mìn
│   ├── hazards.ts           # Quản lý bẫy sân đấu & vòng bo thu hẹp cuối trận
│   ├── powerups.ts          # Đạo cụ rơi giữa sân (Khổng lồ, Mưa bom, Khiên, EMP)
│   ├── ai.ts                # Trí tuệ nhân tạo cho 5–7 xe bot
│   └── matchManager.ts      # Quản lý thời gian 3 phút, điểm số, hồi sinh, lên cấp
├── audio/
│   └── synthAudio.ts        # Tổng hợp tiếng động cơ, súng, va chạm, nổ, khán giả hò reo
└── ui/
    ├── hud.ts               # Giao diện trong trận (HP, Nitro, Minimap, Bảng điểm, Thẻ nâng cấp)
    └── menus.ts             # Màn hình chọn xe (có preview 3D xoay) & Màn hình tổng kết
```

---

## 2. PHONG CÁCH ĐỒ HỌA & ÁNH SÁNG (ART DIRECTION)

### Nguyên tắc tạo hình Chibi / Đồ chơi nhựa (KHÔNG dùng BoxGeometry thô cứng)
* **Bo tròn mọi góc cạnh:** Sử dụng `CapsuleGeometry`, `SphereGeometry`, `CylinderGeometry`, `ExtrudeGeometry` (bật `bevelEnabled: true`, `bevelThickness: 0.08`, `bevelSegments: 3`) hoặc `RoundedBoxGeometry`.
* **Vật liệu (Material):** Dùng `MeshStandardMaterial` với `roughness: 0.35`, `metalness: 0.1` để tạo cảm giác nhựa vinyl bóng bẩy. Kính xe dùng `MeshPhysicalMaterial` hơi trong suốt.
* **Bảng màu:** Tươi sáng, độ tương phản cao (đỏ cherry, vàng chanh, xanh mint, cam neon, tím pastel) nổi bật trên nền cỏ xanh mát mắt.
* **Texture vẽ bằng code (`CanvasTexture`):**
  * Mặt sân cỏ kẻ sọc xanh đậm/nhạt đan xen, có vạch vôi trắng và vòng tròn trung tâm.
  * Số hiệu (`01` đến `08`) và sọc đua dán lên nắp capo/mui xe.

### Ánh sáng, Hậu kỳ & Tối ưu hiệu năng
* **Ánh sáng:**
  * `HemisphereLight` (trời xanh nhạt `#87CEEB`, đất vàng ấm `#EED990`, intensity `0.8`).
  * 1 `DirectionalLight` chính tạo bóng đổ mềm (`renderer.shadowMap.type = THREE.PCFSoftShadowMap`).
  * Các bóng tròn mờ (Blob Shadow) hoặc bóng đổ chuẩn dưới gầm xe giúp xe bám chắc mặt sân.
* **Hậu kỳ (Post-processing):** Dùng `UnrealBloomPass` mức độ nhẹ (`strength: 0.35`, `threshold: 0.85`) để làm phát sáng vạch năng lượng, tia đạn, vòng đếm ngược đạo cụ và đèn pha sân vận động.
* **Sương mù:** `THREE.FogExp2` nhẹ ở viền xa tạo chiều sâu.
* **Tối ưu:**
  * Giới hạn `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))`.
  * Dùng `InstancedMesh` cho hàng trăm khán giả chibi trên khán đài (lắc lư nhẹ theo nhịp) và các mảnh vỡ/hạt hiệu ứng.

---

## 3. THIẾT KẾ ĐẤU TRƯỜNG SÂN BÓNG (ARENA DESIGN)

* **Kích thước:** Hình chữ nhật bo tròn 4 góc (tỷ lệ `1.5 : 1`, ví dụ `90 x 60` đơn vị) để tránh việc xe bot bị kẹt ở góc vuông.
* **Cấu trúc sân:**
  * Mặt cỏ phẳng kẻ sọc + vạch sân bóng đá phát sáng nhẹ.
  * Hàng rào đệm bao quanh sân (màu trắng/đỏ sọc, có độ nảy nhẹ khi xe tông vào).
  * 4 trụ đèn pha lớn ở 4 góc sân.
  * Khán đài vòng cung bao quanh với các khối chibi đại diện khán giả nhún nhảy, reo hò khi có xe bị hạ gục.
  * 1 Bảng màn hình LED khổng lồ ở cạnh trên sân (cập nhật thời gian/tỷ số bằng `CanvasTexture`).

### Chướng ngại vật & Bẫy sân đấu (Bắt buộc có báo hiệu trước)
1. **Cột đệm Pinball (4 cột bố trí đối xứng khu vực trung lộ):** Hình trụ tròn phát sáng viền neon. Xe tông vào sẽ nảy bật ngược lại rất mạnh kèm tia lửa và tiếng *boing*.
2. **Bệ lò xo bật tung (2–4 bệ ở gần biên):** Đứng lên sẽ phóng xe bay vọt lên không trung theo hướng định sẵn (dùng để thoát vây hoặc hất địch).
3. **Ô sàn phóng điện / Gai nhọn (4 khu vực):** Trước khi kích hoạt, mặt sàn **chớp màu đỏ-vàng cảnh báo trong 1.2 giây**, sau đó mới phóng gai/điện gây sát thương và làm choáng 0.8 giây.
4. **Cần gạt quay chậm (tùy chọn ở vòng trong):** Thanh đệm có đèn cảnh báo xoay chậm, buộc các xe phải liên tục di chuyển, không thể đứng yên một chỗ.

---

## 4. HỆ THỐNG XE CHIBI & VŨ KHÍ (4 DÒNG CỐT LÕI)

Mỗi trận đấu có **6 đến 8 xe** (1 người chơi + 5–7 bot AI). Các xe được xây dựng từ 4 khung cốt lõi sau, phối màu và gắn số hiệu khác nhau:

| Dòng xe | Tạo hình Procedural Chibi | Chỉ số (HP / Tốc độ / Nặng) | Vũ khí mặc định | Nâng cấp đặc trưng (Cấp 1 → 3) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Buggy "Quả Nhộng"** | Thân bầu dục bo tròn, bánh sau to hơn bánh trước, ống xả đôi phía sau. | Cân bằng (100 HP / Nhanh / Trung bình) | **Súng máy đôi:** Bắn đạn năng lượng tốc độ cao. | Đạn nảy tường 1 lần → Thêm tên lửa mini tự tìm mục tiêu. |
| **2. Tank Lùn / Xe Ủi** | Thân vuông bo góc dày dặn, có lưỡi ủi phía trước, tháp pháo tròn nhỏ trên nóc. | Trâu bò (160 HP / Chậm / Rất nặng) | **Pháo cầu vồng:** Bắn đạn bay vồng qua chướng ngại, nổ lan (AoE). | Lưỡi ủi gây sát thương húc → Sóng xung kích đẩy bay địch khi dùng Nitro. |
| **3. Monster Truck Béo** | Gầm cao, 4 bánh xe khổng lồ có gai lốp, thân xe bán tải chibi ngắn ngủn. | Đầm chắc (135 HP / Vừa / Nặng) | **Vòng lưỡi cưa / Xung điện cận chiến:** Gây sát thương liên tục quanh xe. | Tăng bán kính lưỡi cưa → Hút nhẹ xe địch ở gần vào tâm va chạm. |
| **4. Xe Đua RC Nhí** | Dáng thấp, thuôn gọn, cánh gió đuôi to bản và ăng-ten rung lắc trên nóc. | Cơ động (85 HP / Siêu nhanh / Nhẹ) | **Tia Laser ngắn:** Bắn tức thời, chuẩn xác, hồi nhanh. | Rải mìn mini dọc vệt drift → Dash điện lướt xuyên qua địch gây sát thương. |

---

## 5. CƠ CHẾ GAMEPLAY, ĐIỀU KHIỂN & CAMERA

### Thể thức trận đấu
* **Thời lượng:** 3 phút (180 giây).
* **Hồi sinh nhanh:** Khi hết HP, xe nổ tung thành các mảnh ốc vít/lò xo. Sau **2.5 giây**, xe hồi sinh ở góc an toàn với **2 giây khiên bất tử** (nhấp nháy trong suốt).
* **Tính điểm:** Hạ gục đối thủ (+100 điểm + 1 Kill), Hỗ trợ (+40 điểm). Người nhiều điểm/Kill nhất khi hết giờ sẽ thắng.
* **Cao trào 30 giây cuối (Sudden Death):** Một **Vòng bo năng lượng đỏ rực** xuất hiện từ viền sân và thu hẹp dần về vòng tròn trung tâm. Xe ở ngoài vòng bo bị trừ máu liên tục, ép toàn bộ 6–8 xe hỗn chiến điên cuồng ở giữa sân.

### Điều khiển & Camera
* **Điều khiển (Arcade cực mượt):**
  * `W / A / S / D` hoặc `Phím mũi tên`: Lái xe (tự động có cảm giác drift nhẹ khi cua gắt, để lại vệt bánh xe và khói trắng).
  * `Space`: Kích hoạt **Nitro Boost** (tăng tốc đột biến, phun lửa xanh ở ống xả, có thanh hồi năng lượng).
  * `Chuột trái` hoặc `Tự động ngắm bắn (Auto-aim toggle)`: Vũ khí tự động hướng nòng về kẻ địch gần nhất trong tầm bắn (hoặc ngắm theo con trỏ chuột) để người chơi tập trung lạng lách, né bẫy và húc nhau.
* **Camera:** Góc nhìn nghiêng từ trên xuống khoảng `38°–42°`, bám mượt theo xe người chơi bằng nội suy (`lerp`). Tự động rung nhẹ (`screen shake`) khi va chạm mạnh, bắn pháo hoặc có vụ nổ gần.

### Cảm giác va chạm (Game Feel / Juice)
* **Hit-flash:** Xe trúng đạn chớp sáng màu trắng trong 80ms.
* **Squash & Stretch:** Khi húc nhau hoặc nảy cột pinball, mô hình xe hơi co bẹp/giãn nhẹ trong 150ms rồi đàn hồi lại.
* **Vụ nổ đồ chơi:** Khi bị hạ gục, văng ra các khối bánh răng, lò xo, bánh xe con xoay vòng trên cỏ trước khi mờ dần.

---

## 6. HỆ THỐNG NÂNG CẤP & ĐẠO CỤ HỖ TRỢ

### Nâng cấp trong trận (Không làm đứt nhịp)
* Xe bị trúng đạn hoặc nổ tung sẽ rơi ra **Ốc vít / Bánh răng phát sáng (XP)**.
* Khi ăn đủ XP và lên cấp, màn hình hiện gọn 3 thẻ nâng cấp nhỏ ở cạnh dưới/trên (chọn nhanh bằng phím `1`, `2`, `3` hoặc click chuột mà không cần tạm dừng quá lâu):
  * Nâng cấp vũ khí riêng của dòng xe.
  * Tăng 20% máu tối đa & hồi ngay 40% máu.
  * Gắn cản gai phía trước (tăng sát thương húc).
  * Giảm thời gian hồi Nitro & tăng tốc độ di chuyển.

### Ô Đạo cụ hỗ trợ mạnh mẽ (Trung tâm sân)
* Cứ mỗi **20–25 giây**, vòng tròn giữa sân phát sáng và hiện đồng hồ đếm ngược 3 giây trước khi thả 1 **Thùng quà khổng lồ** từ trên trời xuống (có dù nhỏ).
* Xe nào chạm vào trước sẽ nhận ngẫu nhiên 1 hiệu ứng cực mạnh trong 8–10 giây:
  1. **Khổng lồ hóa (Giant Mode):** Xe phóng to `1.6x`, miễn nhiễm đẩy lùi, húc văng và cán bẹp đối thủ cực đau.
  2. **Mưa Bom (Bomb Rain):** Thả liên tục 6–8 quả bom có vòng đỏ báo trước xung quanh các đối thủ gần nhất.
  3. **Khiên Phản Đạn:** Tạo quả cầu năng lượng bọc quanh xe, bật ngược toàn bộ đạn bắn vào.
  4. **Sóng EMP:** Phóng vòng sóng xanh cực rộng làm tê liệt động cơ mọi đối thủ xung quanh trong 2 giây.

---

## 7. TRÍ TUỆ NHÂN TẠO ĐỐI THỦ (AI BOTS)

Mỗi bot (5–7 con) chạy một **Máy trạng thái (Finite State Machine)** đơn giản nhưng hiệu quả, có độ trễ phản xạ nhẹ để tạo cảm giác tự nhiên:
1. **`AVOID_HAZARD` (Ưu tiên cao nhất):** Kiểm tra khoảng cách tới tường, ô bẫy đang chớp đỏ, và mép vòng bo 30 giây cuối để bẻ lái né tránh.
2. **`CHASE_POWERUP`:** Khi thùng quà giữa sân sắp rơi hoặc đã rơi, các bot ở gần sẽ ưu tiên lao vào tranh giành.
3. **`COMBAT`:**
   * *Tank / Monster Truck:* Chủ động lao vào áp sát, dùng Nitro húc đối thủ vào bẫy hoặc cột pinball.
   * *Buggy / RC:* Giữ khoảng cách trung bình, chạy vòng quanh (strafe) để xả đạn và né đạn.
4. **`COLLECT_XP`:** Khi không có mục tiêu gần, tự động đi gom bánh răng/ốc vít rơi trên sân và tự chọn nâng cấp ngẫu nhiên khi lên cấp.

---

## 8. GIAO DIỆN (UI/HUD) & ÂM THANH (WEB AUDIO)

### Giao diện (UI/HUD)
* **Màn hình bắt đầu:** Nền 3D hiển thị trực tiếp chiếc xe đang chọn xoay chậm trên bục giữa sân vận động. Cho phép chọn 1 trong 4 dòng xe, xem thanh chỉ số và bấm **VÀO TRẬN**.
* **Trong trận (HUD):**
  * *Góc trên giữa:* Đồng hồ đếm ngược (3:00), Số mạng (Kills), Hạng hiện tại (`#1 / 7`).
  * *Góc dưới trái:* Minimap / Radar hình sân bóng hiện chấm vị trí các xe, thùng quà và vòng bo.
  * *Góc dưới phải:* Thanh Máu (HP), Thanh Nitro, Thanh Kinh nghiệm (XP) & Cấp độ.
  * *Thông báo nổi:* Kill Feed nhỏ ở góc trên phải, thông báo lớn ở giữa khi "THÙNG QUÀ SẮP RƠI" hoặc "30 GIÂY CUỐI - VÒNG BO THU HẸP".
* **Màn hình kết thúc:** Bảng xếp hạng đầy đủ (Hạng, Tên xe, Kills, Điểm) + nút **CHƠI LẠI**.

### Âm thanh tổng hợp (Web Audio API — `synthAudio.ts`)
* Tiếng động cơ rè nhẹ thay đổi cao độ (`frequency`) theo vận tốc xe.
* Tiếng bắn laser (sine sweep), pháo nổ (filtered white noise), lưỡi cưa (sawtooth).
* Tiếng *boing* đàn hồi khi đụng cột pinball.
* Tiếng nổ tung và tiếng khán giả hò reo tổng hợp khi có xe bị hạ gục.
* Có nút Bật/Tắt âm thanh ở góc màn hình.

---

## 9. LỘ TRÌNH TRIỂN KHAI CHO ANTIGRAVITY (3 GIAI ĐOẠN)

> **Lưu ý cho Agent:** Không viết dồn toàn bộ game trong một lần duy nhất. Hãy thực hiện và kiểm tra lần lượt theo đúng 3 giai đoạn dưới đây:

* **Giai đoạn 1 — Khung sân đẹp & Cảm giác lái mượt:**
  * Khởi tạo dự án Vite + TypeScript + Three.js.
  * Dựng sân bóng đá bo góc, cỏ sọc `CanvasTexture`, 4 trụ đèn pha, khán đài chibi (`InstancedMesh`), ánh sáng + đổ bóng mềm + `UnrealBloomPass`.
  * Dựng 4 dòng xe chibi procedural và cho người chơi lái thử, drift, dùng Nitro, va chạm nảy với tường và 4 cột đệm pinball.
* **Giai đoạn 2 — Chiến đấu, Bẫy & 5–7 Bot AI:**
  * Triển khai hệ thống HP, vũ khí riêng cho 4 dòng xe, hiệu ứng hit-flash, squash & stretch, vụ nổ ốc vít và hồi sinh sau 2.5s.
  * Thêm 5–7 bot AI chạy FSM biết né tường/bẫy và chiến đấu.
  * Thêm bệ lò xo, ô sàn phóng điện (có báo hiệu 1.2s) và vòng bo 30 giây cuối.
* **Giai đoạn 3 — Nâng cấp, Đạo cụ lớn, UI & Âm thanh:**
  * Thêm bánh răng XP, hệ thống chọn nhanh 1 trong 3 thẻ nâng cấp (`1/2/3`).
  * Thêm thùng quà rơi giữa sân (Khổng lồ, Mưa bom, Khiên, EMP).
  * Hoàn thiện màn hình chọn xe 3D, HUD đầy đủ (Minimap, Bảng điểm, Kill feed) và hệ thống âm thanh Web Audio API.