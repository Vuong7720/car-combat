# GAME DESIGN REVIEW & ĐỀ XUẤT CẢI TỔ: APEX ARENA 3D

> **Phạm vi kiểm tra:** Đọc trực tiếp toàn bộ mã nguồn trong `src/` và đối chiếu với tài liệu đặc tả cũ `c_t_k_thu_t_game_u_tr_ng_xe_chibi_3d.md`. Mọi phân tích dưới đây lấy **code thực tế làm chuẩn**.

---

## Bước 0: Hồ sơ hiện trạng

### 1. Tổng quan kỹ thuật & Độ lệch so với tài liệu thiết kế cũ
- **Engine & Cấu trúc:** Web 3D chạy trên Vite + TypeScript + Three.js (`UnrealBloomPass`, `CanvasTexture`, Web Audio API `SynthAudio`).
- **Độ lệch đáng chú ý giữa tài liệu cũ (`c_t_k_thu_t_game_u_tr_ng_xe_chibi_3d.md`) và code thực tế:**
  - Tài liệu cũ quy định sân `90 x 60` và cấm dùng file `.glb`. Code thực tế đã phóng to sân lên **`320 x 216`** (`ARENA.WIDTH: 320, DEPTH: 216` trong `src/config/constants.ts:33-35`) và nạp 5 mô hình `.glb` thật (`public/assets/models/*.glb` qua `preloadVehicleModels()` trong `src/main.ts:135`).
  - Màn hình chính đã đổi tên thành **`APEX ARENA 3D — Đấu Trường Xe Chiến Đấu eSports`** (`src/ui/menus.ts:24-25`), nhưng bảng LED trong sân vẫn ghi **`CHIBI CAR ARENA LIVE`** (`src/models/textures.ts:328`), thẻ nâng cấp vẫn ghi **`Giáp Nhựa Siêu Bền`** (`src/config/constants.ts:216`), và hiệu ứng nổ vẫn là đồ chơi văng ốc vít (`emitToyExplosion` trong `src/scene/particles.ts:294`).

### 2. Vòng lặp 30 giây lặp lại nhiều nhất (Actual Core Loop)
1. **Di chuyển & Tự bắn:** Người chơi lái 1 trong 4 dòng xe (`buggy`, `tank`, `monster`, `rc` trong `CAR_SPECS`) bằng `WASD`/phím mũi tên trên mặt sân `320 x 216` cùng 7 bot AI (`MATCH.BOT_COUNT = 7`, tổng 8 xe — dù HTML khởi tạo của HUD ghi cứng `#1 / 7` ở `src/ui/hud.ts:29` trước khi cập nhật). Mặc định `autoAim = true` (`src/main.ts:44`), hệ thống tự ép `player.input.fire = true` (`src/game/matchManager.ts:421`) và tự khóa mục tiêu gần nhất trong `weaponRange` (`36–38` đơn vị với xe bắn xa; `6.8` với Monster).
2. **Dùng Nitro:** Bấm `Space` để kích hoạt tăng tốc (`nitroSpeedMult: 1.44–1.52`), tiêu hao `36/s` và tự hồi `14/s` (`PHYSICS.NITRO_DRAIN`, `NITRO_REGEN` trong `src/config/constants.ts:63-64`).
3. **Ăn XP & Chọn thẻ nâng cấp:** Khi một xe bị hạ gục (`killCar` ở `src/game/matchManager.ts:266`), xe đó rơi 4 cục XP (`spawnXP(x, z, 4, 22)` = 88 XP), tự hút về xe gần trong bán kính `5.5` (`src/game/powerups.ts:127`). Đủ mốc XP (`nextLevelXp` khởi điểm `60`, nhân `1.35` mỗi cấp) sẽ bật 3 thẻ nâng cấp (`UPGRADE_OPTIONS`, chọn bằng phím `1/2/3` hoặc `Q/E/R`, tự chọn thẻ đầu sau 10 giây ở `src/ui/hud.ts:160`).
4. **Tranh thùng quà giữa sân:** Cứ mỗi `20s` (`MATCH.POWERUP_INTERVAL`, lần đầu sau `14s` ở `src/game/powerups.ts:38`), 1 thùng quà rơi ở tọa độ `(0, 0)` cấp ngẫu nhiên 1 trong 4 hiệu ứng: `giant` (9s), `bomb_rain` (7s), `reflect_shield` (9s), `emp` (choáng 2.0s bán kính 16).
5. **Chết & Hồi sinh:** Hết HP -> chờ `2.5s` (`MATCH.RESPAWN_DELAY`) -> hồi sinh tại điểm xa địch nhất trong 8 `SPAWN_POINTS` với `2.0s` khiên bất tử (`MATCH.SPAWN_SHIELD`).

### 3. Tiến trình màn chơi
- Chỉ có **1 chế độ duy nhất**: Free-for-all Deathmatch `180s` (`MATCH.DURATION = 180`).
- **Tính điểm:** `+100` điểm/Kill, `+40` điểm/Assist trong cửa sổ `5s` (`MATCH.KILL_SCORE`, `ASSIST_SCORE`, `ASSIST_WINDOW`).
- **30 giây cuối (`MATCH.SUDDEN_DEATH_TIME = 30`):** Vòng bo đỏ thu từ bán kính `178` về `28` (`HazardSystem.getRingRadius` trong `src/game/hazards.ts:31-37`), gây `20 DMG/s` cho xe đứng ngoài.
- Kết thúc `180s` hiện bảng xếp hạng (`renderEndScreen` trong `src/ui/menus.ts:78`), bấm `CHƠI LẠI` để xóa sạch toàn bộ trạng thái và chơi lại từ đầu.

### 4. Kịch bản / Bối cảnh người chơi thực sự nhìn thấy
- **Không có kịch bản, không có cốt truyện, không có tuyến tiến trình giữa các trận.**
- Toàn bộ ngữ cảnh nằm ở: tiêu đề menu (`APEX ARENA 3D`), mô tả 1 dòng về vũ khí của 4 dòng xe, 7 bot mang tên mã số (`Vortex-02` đến `Blaze-08`), sân cỏ bóng đá bọc đường nhựa, bảng LED đếm giờ + tên người dẫn đầu, kill-feed dạng `"[A] hạ gục [B]"`, và 2 thông báo sự kiện (`THÙNG QUÀ SẮP RƠI GIỮA SÂN!`, `30 GIÂY CUỐI — VÒNG BO THU HẸP!`).

---

## Bước 1: Ruthless Game Critic (Phản biện tàn nhẫn)

*Góc nhìn: Người chơi khó tính vừa đóng tab sau 5 phút chơi thử.*

### Lỗ hổng 1: Sân đấu quá loãng so với tầm nhìn — Chơi 3 phút nhưng phần lớn thời gian là chạy tìm địch
- **Căn cứ code:** `ARENA` rộng **`320 x 216`** (`src/config/constants.ts:33-35`), diện tích ~69.120 đơn vị vuông cho đúng 8 xe. Trong khi đó camera đặt ở `(x, 26, z + 34)` với `fov = 46` (`src/main.ts:183-195`), khung hình thực tế chỉ bao quát khoảng `60 x 45` đơn vị. Tốc độ xe chỉ `21–29.5` đơn vị/giây (`CAR_SPECS`).
- **Hậu quả:** Người chơi phải chạy 5–10 giây qua bãi cỏ trống mới đụng 1–2 xe. Toàn bộ bẫy môi trường bị pha loãng đến mức vô hại: 6 bệ lò xo nằm tít ở biên (`±125`, `±78`), 6 ô bẫy điện `9.5 x 9.5` quá nhỏ để ép ai phải đi qua. Tệ hơn, bot AI chỉ chịu lao ra ăn thùng quà trung tâm nếu đứng cách `(0, 0)` dưới **`28` đơn vị** (`src/game/ai.ts:76`) — nên thùng quà giữa sân thường rơi xuống rồi nằm đó chờ người chơi tự chạy ra nhặt mà không hề có giao tranh.

### Lỗ hổng 2: Auto-Aim mặc định + Nitro không có đánh đổi biến lối chơi thành "giữ WASD lượn vòng"
- **Căn cứ code:** `autoAim = true` mặc định (`src/main.ts:44`), tự bật `fire = true` liên tục (`src/game/matchManager.ts:421`). Người chơi không cần căn góc, không cần quản lý đạn hay chọn thời điểm nổ súng.
- Cùng lúc đó, thanh **Nitro (`Space`)** không hề có bất kỳ chi phí đánh đổi nào: bật là nhanh hơn (`1.44–1.52x`), không bị khóa súng, không bị giảm tốc độ bẻ lái, không có trạng thái quá nhiệt. Đáng chú ý, hai hằng số `PHYSICS.DRIFT_GRIP: 6.5` và `PHYSICS.NORMAL_GRIP: 12.0` được khai báo trong `src/config/constants.ts:60-61` nhưng **hoàn toàn không được sử dụng trong `src/game/physics.ts`** — xe không thực sự có cơ chế drift có kỹ năng, chỉ là bám đường trượt nhẹ đều đặn.
- **Hậu quả:** Trong suốt trận đấu, quyết định tối ưu duy nhất là giữ `WASD` chạy vòng tròn quanh địch và bấm `Space` mỗi khi thanh Nitro đầy. Không có sai lầm kỹ năng, không có đánh đổi giữa Tốc độ — Độ chính xác — An toàn.

### Lỗ hổng 3: Chết không có hình phạt, dẫn đầu không có áp lực — Nhịp trận phẳng từ giây 0 đến giây 150
- **Căn cứ code:** Khi xe nổ (`killCar` ở `src/game/matchManager.ts:266`) và hồi sinh (`respawnCar` ở `src/game/matchManager.ts:333`), xe chỉ mất `2.5s` chờ, **giữ nguyên 100% điểm, 100% cấp độ, 100% nâng cấp**, và nhận lại đầy bình HP + Nitro + `2.0s` bất tử.
- **Hậu quả:** Không có bất kỳ lý do chiến thuật nào để rút lui khi còn 15% máu. Lao vào đổi mạng hay né đạn khéo léo cho giá trị điểm tương đương nhau. Từ giây 0 đến giây 150 không có biến cố nào làm thay đổi cục diện; người chơi chỉ nhìn số Kill tăng đều một cách vô cảm cho đến khi vòng bo xuất hiện ở 30 giây cuối.

### Lỗ hổng 4: Hệ thống nâng cấp bị lỗi thiết kế & quảng cáo "ảo" 2 kỹ năng Cấp 3
- **Căn cứ code:**
  - `CAR_SPECS.tank.weaponDesc` (`src/config/constants.ts:96`) hứa hẹn **Cấp 3: "Sóng xung kích Nitro"**; `CAR_SPECS.rc.weaponDesc` (`src/config/constants.ts:138`) hứa hẹn **Cấp 3: "Dash điện khi Nitro"**. Tuy nhiên, kiểm tra toàn bộ `src/game/weapons.ts`, `src/game/physics.ts` và `src/game/matchManager.ts`: **cả hai kỹ năng này hoàn toàn không tồn tại trong code** (biến `dashCooldown` trong `src/game/types.ts:54` chỉ được đếm ngược về 0 ở `src/game/weapons.ts:342` rồi không bao giờ được gọi!).
  - Trong `applyUpgrade` (`src/game/matchManager.ts:192-193`), `weaponLevel` bị chặn trần ở `3`, nhưng `giveXP` (`src/game/matchManager.ts:216`) vẫn trộn toàn bộ `UPGRADE_OPTIONS` kể cả `weapon_up` khi xe đã đạt vũ khí Cấp 3 — người chơi chọn nhầm sẽ mất trắng 1 lần lên cấp.
  - Khi lên cấp, 3 thẻ nâng cấp bật đè lên màn hình mà không làm chậm nhịp trận, buộc người chơi hoặc bỏ lái để đọc chữ, hoặc bấm bừa `1/2/3` (nếu bỏ qua 10s thì tự chọn thẻ 0 ở `src/ui/hud.ts:160`).

### Lỗ hổng 5: Bản sắc vỡ mảnh & Không có động lực tâm lý để đánh bại đối thủ
- **Căn cứ code:** Menu ghi `APEX ARENA 3D — eSports`, sân vẽ đường pitch bóng đá, bảng LED ghi `CHIBI CAR ARENA LIVE`, nâng cấp ghi `Giáp Nhựa Siêu Bền`, vụ nổ là ốc vít đồ chơi. 7 đối thủ AI (`BOT_PROFILES`) dùng chung 1 hàm `updateBotAI` (`src/game/ai.ts`) chỉ phân biệt 2 hành vi (lao húc vs chạy ngang), không có vai trò, không có mối thù hay trạng thái nổi bật trong trận.
- **Hậu quả:** Người chơi không cảm thấy mình đang tham gia một cuộc chơi có luật lệ hay bối cảnh rõ ràng, cũng không có bất kỳ sự hả hê hay cay cú nào khi hạ gục hoặc bị hạ gục bởi `Cobalt-03` hay `Solaris-04`.

---

## Bước 2: Core Gameplay Designer (Kiến trúc sư Lối chơi)

*Nguyên tắc: Không nhồi hệ thống rườm rà (crafting, skill tree, thế giới mở). Chỉ chỉnh luật cốt lõi để tạo ra quyết định đánh đổi thực sự ngay trên đường chạy.*

### Hướng 1 — Tinh chỉnh nhẹ: "Nén Đấu Trường & Nitro Quá Tải"
- **Thay đổi cụ thể:**
  1. **Nén kích thước sân** `ARENA` từ `320 x 216` xuống **`160 x 110`** (`constants.ts`), kéo 6 ô bẫy điện và 4 cần gạt sát vào 2 trục giao tranh chính; tăng tầm phát hiện thùng quà của AI trong `ai.ts` từ `28` lên `85` để ép 4–6 xe tranh cướp thùng quà mỗi 20 giây.
  2. **Tạo đánh đổi cho Nitro & Drift (`physics.ts`):** Khi bấm `Space` (Nitro), xe tăng tốc `1.55x` và sát thương húc tăng `1.8x`, nhưng **tốc độ bẻ lái (`turnSpeed`) giảm 50% và tạm ngắt súng bắn xa** (chuyển sang trạng thái lao đâm). Ngược lại, áp dụng thật `DRIFT_GRIP` khi bẻ lái gắt (`|angleDiff| > 0.65`) để nạp ngược `+22 Nitro/giây`.
  3. **Vá lỗi tiến trình nâng cấp & thưởng kết liễu:** Hiện thực hóa đủ 2 chiêu Cấp 3 đang thiếu (Tank phóng vòng xung kích đẩy lùi khi kích Nitro; RC lướt điện xuyên địch khi kích Nitro), lọc bỏ thẻ `weapon_up` khỏi pool khi `weaponLevel >= 3`, và cộng ngay `+18% HP` khi trực tiếp hạ gục địch (Kill Sustain) để thưởng cho lối đánh áp sát.
- **Quyết định khó khăn / đánh đổi trong vòng 5 giây tới:**
  > *"Xe địch trước mặt còn 25% máu nhưng đang chạy sát ô bẫy điện chuẩn bị phóng gai: mình có nên bật Nitro lao thẳng vào húc kết liễu để ăn hồi máu (chấp nhận mất súng và không kịp bẻ lái nếu địch lách né — tự lao vào bẫy), hay phanh drift tích Nitro rồi bắn tỉa từ xa nhưng chấp nhận nguy cơ bị bot khác cướp mạng?"*

### Hướng 2 — Bẻ lái cơ chế (Unique Hook): "BOUNTY CORE — Lõi Năng Lượng & Vòng Nộp Điểm"
- **Giữ nguyên khung 4 dòng xe, 8 xe, trận 3 phút, nhưng thay 1 luật cốt lõi:** Bỏ việc cộng `+100` điểm cứng ngay khi giết địch. Thay bằng cơ chế **giữ Lõi Năng Lượng (Cores) trên thân xe và phải Nộp Điểm (Bank)** để chốt sổ:
  1. **Tích Lõi (Carry):** Hạ gục đối thủ nhận `2 Lõi`, nhặt thùng quà nhận `2 Lõi` + buff. Lõi gắn trực tiếp thành chuỗi quả cầu phát sáng bay theo đuôi xe (tối đa `5 Lõi`).
  2. **Đánh đổi trực tiếp trên chỉ số xe:** Mỗi Lõi đang ôm cộng **`+12% sát thương vũ khí`** và **`+15 điểm/giây`** thưởng sinh tồn, **NHƯNG** làm **`-6% tốc độ tối đa`** (ôm 5 Lõi chậm đi 30%) và gắn dấu **Mục Tiêu Truy Nã** lên minimap toàn sân. Bot AI (`ai.ts`) được lập trình ưu tiên săn xe đang ôm nhiều Lõi nhất.
  3. **Rủi ro mất trắng:** Nếu bị nổ tung khi đang ôm Lõi, **70% số Lõi văng tung tóe ra sân** (tối thiểu 1 Lõi) để bất kỳ xe nào lao vào nhặt cướp ngay lập tức.
  4. **Vòng Nộp Điểm (Upload Zone):** Cứ mỗi `25s`, 1 trong 2 vùng khung thành (đã được vẽ sẵn trong `createGrassPitchTexture` ở `textures.ts:95`) kích hoạt sáng rực trong `12s`. Đứng trong vòng liên tục `2.5s` sẽ chuyển toàn bộ Lõi thành điểm vĩnh viễn (`100 điểm/Lõi` + thưởng combo `+50` nếu nộp >= 3 Lõi cùng lúc) và hồi `40% HP`. Nhưng trong `2.5s` đó, bạn bị kẹt trong phạm vi hẹp và là mục tiêu tập trung hỏa lực của cả sân.
- **Quyết định khó khăn / đánh đổi trong vòng 5 giây tới:**
  > *"Mình đang ôm 4 Lõi (hỏa lực +48% nhưng xe chậm hơn địch 24% và bị 2 xe kẹp hai bên), Vòng Nộp Điểm phía Tây chỉ còn 5 giây nữa sẽ đóng: mình có nên dốc Nitro lao vào vòng đứng trụ 2.5 giây để chốt 450 điểm vĩnh viễn và hồi máu (rủi ro ăn tên lửa nổ tung mất sạch Lõi), hay bỏ qua vòng nộp để giữ 4 Lõi tiếp tục săn địch ăn điểm/giây nhưng chấp nhận làm bia ngắm cho 7 xe khác?"*

### Hướng 3 — Táo bạo (Đổi mạnh vòng lặp): "OVERDRIVE PINBALL — Hỏng Giáp & Đẩy Vực 3 Hiệp"
- **Thay đổi mạnh vòng lặp chơi:** Chuyển từ "bắn cạn thanh HP" sang **"Làm yếu giáp bằng súng — Kết liễu bằng va chạm môi trường (Knockout / Ring-Out)"**:
  1. **Chỉ số Hỏng Giáp (Instability %: 0% → 250%):** Bỏ thanh HP truyền thống. Đạn từ `Twin Plasma`, `Rocket`, `Railgun` làm tăng `% Hỏng Giáp` của đối thủ nhưng **không thể tự giết xe**. Ngược lại, lực đẩy văng (`knockback`) khi va chạm nhân trực tiếp với `1 + instability / 80`.
  2. **Điều kiện hạ gục:** Chỉ hạ gục được xe khi hất văng chúng đập mạnh vào **Cột Pinball quá tải**, **Ô bẫy điện đang mở**, hoặc **rơi xuống 2 Hố Vực (Pit)** ở 2 đầu khung thành.
  3. **Cấu trúc 3 Hiệp x 60 giây:** Hiệp 1 tường kín (kết liễu qua bẫy điện & Pinball quá tải); Hiệp 2 hai đoạn tường khung thành tụt xuống mở Hố Vực (đẩy địch rơi vực = KO tức thì `+200` điểm); Hiệp 3 vòng bo thu hẹp ép toàn bộ xe về giữa các cột Pinball tăng tốc 2x.
- **Quyết định khó khăn / đánh đổi trong vòng 5 giây tới:**
  > *"Đối thủ đang ở mức 160% Hỏng Giáp ngay sát mép Hố Vực phía Đông, còn bản thân mình cũng đang ở 120%: mình có nên dùng toàn bộ Nitro lao thẳng húc nó rơi vực (nếu nó kịp bẻ lái né, quán tính sẽ cuốn chính mình bay thẳng xuống hố), hay chấp nhận dừng lại bắn thêm 1 loạt Railgun để đẩy nó văng vào cột Pinball bật ngược?"*

---

## Bước 3: Narrative Designer (Thiết kế Tự sự gắn vào hành động)

*Nguyên tắc: Không viết cutscene, không đổ văn bản giới thiệu dài dòng. Mọi thông tin bối cảnh phải nằm trong quy luật sân đấu, nhãn HUD, bảng LED và phản hồi tương tác.*

### Hướng 1 (Nâng đỡ Hướng 1 — Nén Đấu Trường & Nitro Quá Tải): **"TURBO CRASH LEAGUE — Đấu Trường Thử Nghiệm Tốc Độ"**
- **Thống nhất chủ đề:** Loại bỏ hoàn toàn di sản "đồ chơi nhựa/Chibi" bị lệch pha. Định vị sân đấu là **đường thử nghiệm va chạm trực tiếp (Live Crash-Test Broadcast)**. Sửa đồng bộ chữ bảng LED (`textures.ts`) thành `APEX CRASH LIVE`, đổi `Giáp Nhựa Siêu Bền` thành `Khung Hợp Kim Titan`.
- **Tự sự qua đối thủ & Micro-text:**
  - Gán **Nhãn Tính Cách (Archetype Tag)** trực tiếp lên nameplate của 7 bot (dựa trên thông số hành vi thực tế trong `ai.ts`): `[CẢM TỬ] Solaris-04` (chuyên dùng Nitro húc), `[TỈA XA] Vortex-02` (giữ khoảng cách), `[CƯỚP QUÀ] Apex-07` (luôn săn thùng quà).
  - Cơ chế **Kẻ Thù Truyền Kiếp (Nemesis):** Khi 1 bot hạ gục người chơi, trên đầu bot đó hiện biểu tượng mục tiêu đỏ `[THÙ HẬN]` và kill-feed bật 1 câu ngắn 3–4 chữ đúng tính cách (ví dụ: `"Solaris-04: Đâm nát!"`). Hạ gục lại kẻ đó nhận `+50` điểm và bảng LED nháy dòng `"PHỤC THÙ THÀNH CÔNG!"`.

### Hướng 2 (Nâng đỡ Hướng 2 — Bounty Core): **"APEX BOUNTY CIRCUIT — Cuộc Săn Lõi Độc Quyền"**
- **Thống nhất chủ đề:** Trận đấu là một phi vụ tranh đoạt **Lõi Năng Lượng (Apex Cores)** trong đấu trường khép kín trước khi lưới điện sập xuống ở 30 giây cuối. Tiền thưởng chỉ được tính khi bạn nạp Lõi thành công vào Trạm Thu Hồi (Upload Zone).
- **Tự sự qua môi trường & UI Micro-text:**
  - **Hiệu ứng quyền lực trên toàn sân:** Xe đang ôm nhiều Lõi nhất tự động trở thành **`MOST WANTED`**. Đèn viền neon bao quanh tường sân (`neonMat` trong `src/scene/arena.ts:132`) tự đổi sang màu sơn của xe đó; bảng LED trên khán đài Bắc đổi chữ thành `"TRUY NÃ: [TÊN] — [X] LÕI TRÊN XE!"`.
  - **Micro-text căng thẳng theo trạng thái:**
    - Khi Vòng Nộp Điểm bật sáng: Banner hiện `"TRẠM NẠP MỞ CỬA — VÙNG TÂY (12s)"`.
    - Khi người chơi đứng trong vòng nạp: Thanh tiến trình ngắn hiện ngay dưới tâm xe `"ĐANG TẢI LÕI... 1.8s — GIỮ VỊ TRÍ!"` kèm âm bíp tăng cao độ (`synthAudio.ts`).
    - Khi cướp Lõi từ kẻ dẫn đầu: Banner và popup đổi từ câu trung tính `"hạ gục"` thành `"CƯỚP MẠNG! +3 LÕI TỪ [TÊN]"`.

### Hướng 3 (Nâng đỡ Hướng 3 — Overdrive Pinball): **"SCRAPYARD OVERDRIVE — Lò Thanh Lý Cỗ Máy"**
- **Thống nhất chủ đề:** Các cỗ máy chiến đấu bị loại biên bị thả vào **Lò Thanh Lý Tự Động** — chỉ chiếc xe tồn tại sau 3 pha hủy diệt và đẩy được nhiều đối thủ vào cửa xả rác nhất mới được giữ lại.
- **Tự sự qua 3 Pha điều khiển sân đấu & Trạng thái thân xe:**
  - Thay vì chỉ báo hiệu lúc 30 giây cuối, hệ thống AI Quản Ngục phát 3 lệnh chuyển pha ngắn trên bảng LED + banner:
    - `03:00`: `"PHA 1: THỬ ĐỘ BỀN — BẪY ĐIỆN HOẠT ĐỘNG"`
    - `02:00`: `"PHA 2: MỞ CỬA XẢ RÁC — ĐẨY ĐỊCH XUỐNG VỰC"` (còi hú + 2 cửa khung thành mở toang).
    - `01:00`: `"PHA 3: NÉN LÒ HỦY — KHÔNG CÒN LỐI THOÁT"`
  - **Kể chuyện không dùng chữ (Diegetic Storytelling):** Đổi thanh HP trên đầu xe thành chỉ số **`HỎNG GIÁP: 145%`**. Khi xe vượt mốc `100%`, ống xả tự phun khói đen + tia lửa điện liên tục (`particles.ts`), báo hiệu trực quan cho cả sân biết chiếc xe này sắp bị hất bay chỉ sau 1 cú húc.

---

## Bước 4: Pragmatic Game Director (Đạo diễn cắt Scope)

### 1. Bảng chấm điểm & Đánh giá kỹ thuật trên codebase hiện tại

| Hướng cải tổ | Độ cuốn hút khác biệt (1–10) | Tính khả thi trên codebase (1–10) | Nhóm file cần sửa | Asset mới cần tạo? |
| :--- | :---: | :---: | :--- | :--- |
| **Hướng 1:** Nén Đấu Trường + Nitro Quá Tải + Nemesis | **6.5 / 10** | **9.5 / 10** | `constants.ts`, `physics.ts`, `weapons.ts`, `ai.ts`, `matchManager.ts`, `hud.ts`, `textures.ts` | **Không (0 asset)** |
| **Hướng 2:** Bounty Core (Lõi Năng Lượng + Vòng Nộp Điểm + Most Wanted) | **8.5 / 10** | **8.5 / 10** | `constants.ts`, `types.ts`, `matchManager.ts`, `powerups.ts`, `physics.ts`, `weapons.ts`, `ai.ts`, `arena.ts`, `floatingUI.ts`, `hud.ts`, `textures.ts`, `menus.ts` | **Không (0 asset `.glb` — dùng hình khối Three.js sẵn có cho Lõi & Vòng Nộp)** |
| **Hướng 3:** Overdrive Pinball (Hỏng Giáp % + Hố Vực 3 Hiệp) | **9.0 / 10** | **4.5 / 10** | Phải viết lại gần toàn bộ `physics.ts` (collision tường mở + rơi vực), dựng lại `arena.ts` (tách `ExtrudeGeometry` tường thành nhiều đoạn động), cân bằng lại toàn bộ `weapons.ts`, và viết lại `ai.ts` để bot không tự lao xuống vực | **Cần dựng lại hình học tường & hố vực trong code + VFX mới** |

### 2. Các ý tưởng "vẽ voi" cần cắt bỏ ngay
- **Cắt Hướng 3 (Hố vực / Phá tường / Instability %) khỏi giai đoạn này:** Tường đấu trường hiện tại trong `src/scene/arena.ts:92-117` là 1 khối `ExtrudeGeometry` bo tròn liền mạch và hàm `resolveRoundedArenaWall` (`src/game/physics.ts:22-79`) dùng toán học hình chữ nhật bo góc khép kín. Đục lỗ mở hố vực kéo theo rủi ro bug xuyên tường, kẹt vật lý và AI tự sát hàng loạt, chi phí sửa lỗi gấp 3–4 lần giá trị thu được ở bản thử nghiệm.
- **Không thêm map mới, không thêm xe mới, không thêm hệ thống nâng cấp ngoài trận (meta-progression / garage):** 4 dòng xe `.glb` và 1 sân đấu hiện tại đã đủ tốt về mặt hình ảnh; vấn đề nằm ở **luật chơi và mật độ giao tranh**, không nằm ở thiếu nội dung.
- **Không xây dựng thêm hệ thống hội thoại hay intro màn chơi:** Chỉ dùng micro-text 3–6 chữ trên bảng LED, kill-feed và vòng nạp điểm.

### 3. Chốt phương án đáng làm nhất: **HƯỚNG 2 (BOUNTY CORE) + Gói sửa lõi từ HƯỚNG 1**

**Lý do chọn:**
- Giải quyết triệt để cùng lúc cả 5 lỗ hổng ở Bước 1: nén sân diệt tình trạng chạy tìm địch; Nitro/Drift có đánh đổi kỹ năng; Lõi Năng Lượng tạo hình phạt rõ khi chết và mục tiêu lật kèo đến tận giây cuối; Vòng Nộp Điểm tận dụng luôn 2 vùng khung thành đã vẽ sẵn trên mặt sân (`textures.ts:95`) để tạo điểm nóng giao tranh định kỳ.
- Giữ chi phí triển khai ở mức rất gọn: **0 file `.glb` mới**, không phá vỡ kiến trúc physics/arena hiện tại.

### 4. Lộ trình bản thử nghiệm nhỏ nhất (Vertical Slice / Playtest MVP — 5 hạng mục)

1. **Nén sân, sửa đánh đổi Nitro/Drift & vá bug nâng cấp (`constants.ts`, `physics.ts`, `weapons.ts`, `matchManager.ts`):**
   - Thu gọn `ARENA` về `160 x 110` và bố trí lại tọa độ props/spawn tương ứng.
   - Kích hoạt thật `DRIFT_GRIP` (cua gắt hồi Nitro); khi bật Nitro tăng tốc + sát thương húc nhưng giảm 50% `turnSpeed` và tạm ngắt bắn xa.
   - Code đủ 2 chiêu Cấp 3 đang thiếu (Tank Nitro Shockwave, RC Electric Dash) và chặn thẻ `weapon_up` khỏi pool khi `weaponLevel === 3`.
2. **Hệ thống Lõi Năng Lượng (`types.ts`, `matchManager.ts`, `powerups.ts`):**
   - Thêm thuộc tính `cores` (tối đa `5`) vào `CarEntity`, hiển thị chuỗi lõi phát sáng bay theo đuôi xe bằng `SphereGeometry`/`OctahedronGeometry`.
   - Áp dụng công thức đánh đổi: mỗi Lõi `+12% DMG`, `+15 điểm/giây`, `-6% tốc độ tối đa`. Chết rơi `70%` Lõi ra sân để xe khác nhặt cướp.
3. **Vòng Nộp Điểm luân phiên (`powerups.ts` hoặc `hazards.ts`, `matchManager.ts`):**
   - Cứ mỗi `25s`, kích hoạt 1 vùng hình tròn sáng (tồn tại `12s`) luân phiên giữa vùng khung thành Tây và Đông.
   - Xe đứng trong vòng `2.5s` (có vòng tiến trình trực quan trên mặt sân) sẽ chốt toàn bộ Lõi thành điểm cứng (`100/Lõi` + thưởng combo `+50` khi nộp `>= 3` Lõi) và hồi `40% HP`.
4. **Cập nhật AI săn Lõi & tranh Vòng Nộp (`ai.ts`):**
   - Mở rộng tầm phát hiện thùng quà lên `85`.
   - Bot ưu tiên đuổi theo xe `Most Wanted` (ôm `>= 3` Lõi), lao vào nhặt Lõi rơi trên sân, và tự di chuyển vào Vòng Nộp Điểm khi bản thân đang giữ `>= 2` Lõi.
5. **Đồng bộ Tự sự & Phản hồi Trực quan (`arena.ts`, `textures.ts`, `floatingUI.ts`, `hud.ts`, `menus.ts`):**
   - Đồng bộ toàn bộ nhãn sang chủ đề `APEX BOUNTY CIRCUIT` (xóa chữ `CHIBI CAR ARENA LIVE`, `Giáp Nhựa Siêu Bền`).
   - Đổi màu viền đèn tường sân đấu theo màu xe `Most Wanted`, hiện số Lõi + biểu tượng vương miện trên minimap/nameplate, và cập nhật micro-text cho trạng thái nạp Lõi / cướp Lõi trên bảng LED & banner.
