# GAME DESIGN REVIEW & ĐỀ XUẤT CẢI TỔ: APEX ARENA 3D

> **Phạm vi kiểm tra & Ràng buộc hiện tại:** Đọc trực tiếp mã nguồn thực tế trong `src/`. Kích thước đấu trường lớn **`320 x 216`** là chủ đích thiết kế được giữ nguyên — mọi phân tích và đề xuất cải tổ đều xoay quanh việc **khai thác hiệu quả không gian sân rộng này**.

---

## Bước 0: Hồ sơ hiện trạng

### 1. Cấu trúc kỹ thuật & Bối cảnh đang chạy trong code
- **Engine & Đồ họa:** Web 3D chạy trên Vite + TypeScript + Three.js (`UnrealBloomPass`, `CanvasTexture`, 5 mô hình xe `.glb` trong `public/assets/models/`, Web Audio API `SynthAudio`).
- **Đấu trường (`src/config/constants.ts:33-41`, `src/models/textures.ts:3-105`):**
  - Hình chữ nhật bo tròn kích thước **`320 x 216`** (`HALF_W: 160, HALF_D: 108, CORNER_RADIUS: 44`).
  - Mặt sân đã vẽ sẵn 2 vùng thị giác rõ rệt: **vòng đường đua nhựa (asphalt)** chạy bao quanh bên ngoài và **sân cỏ trung tâm** (có 2 vùng khung thành Tây/Đông và vòng tròn giữa sân).
  - Bố trí đạo cụ môi trường (`constants.ts:162-196`): 8 cột đệm Pinball, 6 bệ lò xo bật tung ở biên (`±125`, `±78`, `±72`), 6 ô bẫy điện (chu kỳ 7.2s: 4.5s nghỉ → 1.2s cảnh báo → 1.5s kích hoạt gây 22 DMG + 0.8s choáng), 4 cần gạt quay chậm.

### 2. Vòng lặp 30 giây lặp lại nhiều nhất (Actual Core Loop)
1. **Di chuyển & Tự bắn:** Người chơi lái 1 trong 4 dòng xe (`buggy`, `tank`, `monster`, `rc` trong `CAR_SPECS`) bằng `WASD`/phím mũi tên cùng 7 bot AI (`MATCH.BOT_COUNT = 7`, tổng 8 xe — dù HTML khởi tạo của HUD ghi cứng `#1 / 7` ở `src/ui/hud.ts:29` trước khi cập nhật). Mặc định `autoAim = true` (`src/main.ts:44`), hệ thống tự ép `player.input.fire = true` (`src/game/matchManager.ts:421`) và tự khóa mục tiêu gần nhất trong `weaponRange` (`36–38` đơn vị với xe bắn xa; `6.8` với Monster).
2. **Dùng Nitro:** Bấm `Space` tăng tốc (`nitroSpeedMult: 1.44–1.52`), tiêu hao `36/s`, tự hồi `14/s` (`PHYSICS.NITRO_DRAIN`, `NITRO_REGEN` trong `src/config/constants.ts:63-64`).
3. **Ăn XP & Chọn thẻ nâng cấp:** Khi xe nổ tung (`killCar` ở `src/game/matchManager.ts:266`), văng ra 4 cục XP (`spawnXP(x, z, 4, 22)` = 88 XP), tự hút ở khoảng cách `5.5` (`src/game/powerups.ts:127`). Đủ mốc XP (`nextLevelXp` khởi đầu `60`, nhân `1.35` mỗi cấp) bật 3 thẻ nâng cấp (`UPGRADE_OPTIONS`, chọn bằng phím `1/2/3` hoặc `Q/E/R`, tự chọn thẻ 0 sau 10 giây ở `src/ui/hud.ts:160`).
4. **Thùng quà giữa sân:** Cứ mỗi `20s` (`MATCH.POWERUP_INTERVAL`, lần đầu sau `14s` ở `src/game/powerups.ts:38`), 1 thùng quà rơi ở `(0, 0)` cho ngẫu nhiên 1 trong 4 buff: `giant` (9s), `bomb_rain` (7s), `reflect_shield` (9s), `emp` (choáng 2.0s bán kính 16).
5. **Chết & Hồi sinh:** Hết HP → chờ `2.5s` (`MATCH.RESPAWN_DELAY`) → hồi sinh tại điểm xa địch nhất trong 8 `SPAWN_POINTS` với `2.0s` khiên bất tử (`MATCH.SPAWN_SHIELD`).

### 3. Tiến trình màn chơi
- **1 chế độ duy nhất:** Free-for-all Deathmatch `180s` (`MATCH.DURATION = 180`). Tính điểm `+100`/Kill, `+40`/Assist trong cửa sổ `5s`.
- **30 giây cuối (`MATCH.SUDDEN_DEATH_TIME = 30`):** Vòng bo đỏ thu từ bán kính `178` về `28` (`HazardSystem.getRingRadius` trong `src/game/hazards.ts:31-37`), gây `20 DMG/s` cho xe đứng ngoài.
- Hết giờ hiện bảng xếp hạng (`renderEndScreen` trong `src/ui/menus.ts:78`), bấm `CHƠI LẠI` để reset toàn bộ.

### 4. Kịch bản / Bối cảnh người chơi thực sự nhìn thấy
- **Không có kịch bản hay tuyến tiến trình giữa các trận.**
- Toàn bộ ngữ cảnh nằm ở: tiêu đề menu `APEX ARENA 3D — Đấu Trường Xe Chiến Đấu eSports` (`menus.ts:24-25`), mô tả 1 dòng về vũ khí, 7 bot tên mã số (`Vortex-02` đến `Blaze-08`), bảng LED sân đấu (hiện vẫn còn dòng chữ cũ `CHIBI CAR ARENA LIVE` ở `textures.ts:328`), thẻ nâng cấp `Giáp Nhựa Siêu Bền` (`constants.ts:216`), kill-feed `"[A] hạ gục [B]"`, và 2 thông báo sự kiện (`THÙNG QUÀ SẮP RƠI GIỮA SÂN!`, `30 GIÂY CUỐI — VÒNG BO THU HẸP!`).

---

## Bước 1: Ruthless Game Critic (Phản biện tàn nhẫn)

*Góc nhìn: Người chơi khó tính vừa đóng tab sau 5 phút chơi thử trên sân lớn `320 x 216`.*

### Lỗ hổng 1: Sân rộng `320 x 216` nhưng thiếu cơ chế dẫn dòng (Flow), tốc độ di chuyển và chỉ dẫn mục tiêu
- **Căn cứ code:** Sân rộng `320 x 216` nhưng camera chỉ bao quát khoảng `60 x 45` đơn vị (`y = 26, z = +34, fov = 46` trong `src/main.ts:183-195`), tốc độ chạy nền chỉ `21–29.5` đơn vị/giây (`CAR_SPECS`), và **không có mũi tên chỉ hướng ngoài khung hình (off-screen indicators)** cho thùng quà hay xe địch.
- Mặt sân trong `textures.ts` đã vẽ sẵn vòng đường đua nhựa bên ngoài và sân cỏ bên trong, nhưng trong `src/game/physics.ts` **cả hai bề mặt có thông số ma sát và tốc độ y hệt nhau**.
- Nghiêm trọng nhất: thùng quà duy nhất rơi ở `(0, 0)`, nhưng bot AI trong `src/game/ai.ts:76` chỉ chịu lao vào ăn thùng quà nếu đứng cách tâm **dưới `28` đơn vị** (`Math.hypot(bot.x, bot.z) < 28`). Trên sân `320 x 216`, xác suất bot đứng gần tâm trong bán kính `28` cực thấp → thùng quà rơi xuống mà không tạo ra điểm nóng giao tranh, còn người chơi phải chạy 6–10 giây qua khoảng trống mới gặp 1–2 xe.

### Lỗ hổng 2: Auto-Aim mặc định + Nitro không có đánh đổi triệt tiêu kỹ năng lái và quyết định chiến thuật
- **Căn cứ code:** `autoAim = true` mặc định (`src/main.ts:44`) tự giữ `player.input.fire = true` mọi lúc (`src/game/matchManager.ts:421`). Người chơi không cần căn góc bắn hay canh nhịp hồi chiêu.
- Thanh **Nitro (`Space`)** không có bất kỳ cái giá nào: bật là nhanh hơn (`1.44–1.52x`), vẫn bắn bình thường, vẫn bẻ lái nguyên vẹn `turnSpeed`. Hai hằng số `PHYSICS.DRIFT_GRIP: 6.5` và `PHYSICS.NORMAL_GRIP: 12.0` được khai báo ở `src/config/constants.ts:60-61` nhưng **không hề được gọi trong `src/game/physics.ts`** — game chưa thực sự có cơ chế drift thưởng kỹ năng.
- **Hậu quả:** Quyết định tối ưu duy nhất là giữ `WASD` lượn vòng tròn và bấm `Space` mỗi khi thanh Nitro đầy. Không có sai lầm kỹ năng, không có đánh đổi giữa Tốc độ — Góc lái — Hỏa lực.

### Lỗ hổng 3: Chết không có hình phạt, dẫn đầu không có áp lực — 150 giây đầu hoàn toàn phẳng
- **Căn cứ code:** Khi xe nổ (`killCar` ở `src/game/matchManager.ts:266`) và hồi sinh (`respawnCar` ở `src/game/matchManager.ts:333`), xe chỉ mất `2.5s` chờ, **giữ nguyên 100% điểm, 100% cấp độ, 100% nâng cấp**, và nhận lại đầy bình HP + Nitro + `2.0s` bất tử.
- **Hậu quả:** Trên một sân rộng rất hợp để rượt đuổi và rút lui chiến thuật, người chơi lại không có lý do gì để giữ mạng khi còn ít máu. Lao vào đổi mạng cho kết quả điểm y hệt việc lái khéo né đạn. Từ giây 0 đến giây 150 không có mục tiêu xoay vòng nào buộc người chơi phải thay đổi vị trí trên sân.

### Lỗ hổng 4: Hệ thống nâng cấp bị lỗi thiết kế & quảng cáo "ảo" 2 kỹ năng Cấp 3
- **Căn cứ code:**
  - `CAR_SPECS.tank.weaponDesc` (`src/config/constants.ts:96`) ghi **Cấp 3: "Sóng xung kích Nitro"**; `CAR_SPECS.rc.weaponDesc` (`src/config/constants.ts:138`) ghi **Cấp 3: "Dash điện khi Nitro"**. Kiểm tra toàn bộ `weapons.ts`, `physics.ts`, `matchManager.ts`: **hai kỹ năng này chưa được code** (`dashCooldown` trong `types.ts:54` chỉ được đếm ngược về 0 ở `weapons.ts:342` rồi bỏ không).
  - `applyUpgrade` (`src/game/matchManager.ts:193`) khóa trần `weaponLevel = 3`, nhưng `giveXP` (`src/game/matchManager.ts:216`) vẫn đưa thẻ `weapon_up` vào 3 lựa chọn ngẫu nhiên ở các cấp sau — chọn vào là mất trắng lượt lên cấp.
  - Khi lên cấp, 3 thẻ bật lên ngay giữa lúc giao tranh không giảm nhịp, nếu không chọn trong 10s thì tự động chọn thẻ đầu (`src/ui/hud.ts:160`).

### Lỗ hổng 5: Bản sắc vỡ mảnh ngay trong chính UI & 7 bot AI vô hồn
- **Căn cứ code:** Menu ghi `APEX ARENA 3D — eSports` (`menus.ts:24-25`), nhưng bảng LED trong sân ghi `CHIBI CAR ARENA LIVE` (`textures.ts:328`), thẻ nâng cấp ghi `Giáp Nhựa Siêu Bền` (`constants.ts:216`), vụ nổ văng ốc vít đồ chơi (`emitToyExplosion`).
- 7 bot AI (`BOT_PROFILES`) dùng chung 1 logic `updateBotAI` (`src/game/ai.ts`) chỉ tách 2 kiểu chạy (lao húc vs chạy ngang), không có vai trò nổi bật hay động lực nào khiến người chơi muốn truy đuổi hay trả thù một cái tên cụ thể.

---

## Bước 2: Core Gameplay Designer (Kiến trúc sư Lối chơi)

*Nguyên tắc: Giữ nguyên đấu trường lớn `320 x 216`, không nhồi hệ thống rườm rà (crafting, skill tree, thế giới mở). Thiết kế cơ chế **tận dụng trực tiếp độ rộng sân** để tạo ra quyết định đánh đổi mỗi 5 giây.*

### Hướng 1 — Tinh chỉnh nhẹ: "Phân Vùng Mặt Sân (Overdrive Lane) & Nitro Quá Tải"
- **Thay đổi cụ thể (giữ sân `320 x 216`):**
  1. **Kích hoạt 2 vùng mặt sân đã vẽ sẵn (`physics.ts`):** Chạy trên **vòng đường nhựa ngoài** (`|x| > 126` hoặc `|z| > 84`) nhận hiệu ứng **Overdrive Lane: `+30%` tốc độ tối đa và hồi Nitro gấp `2x`** (cho phép di chuyển xuyên sân `320 x 216` chỉ trong 3–4 giây để bọc lót hoặc đuổi địch), nhưng không có chỗ che chắn. Chạy vào **sân cỏ trung tâm** giữ tốc độ chuẩn nhưng tập trung thùng quà, XP và 8 cột Pinball để cắt góc né đạn.
  2. **Kéo tụ giao tranh & Định hướng sân rộng (`ai.ts`, `hud.ts`):** Tăng tốc độ cơ bản mọi xe `+15%`, mở rộng tầm phát hiện thùng quà của AI từ `28` lên **`140`** để ép 5–6 xe hội tụ mỗi 20s, và thêm **mũi tên chỉ hướng ven màn hình (off-screen indicators)** trỏ về thùng quà và người dẫn đầu.
  3. **Tạo đánh đổi cho Nitro/Drift & Vá lỗi nâng cấp (`physics.ts`, `weapons.ts`, `matchManager.ts`):** Kích hoạt `DRIFT_GRIP` khi cua gắt (`|angleDiff| > 0.65`) để nạp ngược `+25 Nitro/s`. Khi bật Nitro (`Space`), tăng tốc `1.55x` & sát thương húc `1.8x` nhưng **giảm 50% `turnSpeed` và tạm ngắt bắn xa**. Hoàn thiện 2 chiêu Lv3 bị thiếu (Tank Nitro Shockwave, RC Electric Dash), loại `weapon_up` khi đạt Lv3, và hồi `+18% HP` khi trực tiếp hạ gục địch.
- **Quyết định khó khăn / đánh đổi trong vòng 5 giây tới:**
  > *"Thùng quà sắp rơi ở tâm sân nhưng xe mình còn 35% máu và đang ở gần biên: mình có nên chạy vòng ra đường nhựa ngoài để lấy +30% tốc độ & hồi đầy Nitro rồi lao vào húc tranh quà (nguy cơ đến chậm mất quà vào tay bot), hay cắt thẳng qua bãi cỏ trung tâm (chậm hơn, dễ bị bắn chặn) để kịp chạm thùng trước?"*

### Hướng 2 — Bẻ lái cơ chế (Unique Hook cho sân rộng): "BOUNTY CORE — Rượt Đuổi Lõi Năng Lượng Xuyên Sân"
- **Tại sao cơ chế này sinh ra cho sân `320 x 216`:** Trên sân nhỏ, vừa ăn điểm là bị bắn chết ngay, không có đất diễn cho rượt đuổi tốc độ cao. Sân `320 x 216` tạo đủ khoảng cách để biến mỗi pha ôm Lõi thành một cuộc **rượt đuổi và chặn đầu (High-Speed Pursuit & Interception)** thực thụ xuyên qua đường nhựa biên, bệ lò xo và cột Pinball.
- **Đổi 1 luật cốt lõi trên khung cũ:** Bỏ luật cộng `+100` điểm cứng ngay khi giết địch. Thay bằng cơ chế **Ôm Lõi → Chạy Xuyên Sân → Nộp Điểm (Bank)**:
  1. **Tích Lõi (Cores — tối đa 5):** Hạ gục địch nhận `2 Lõi`, nhặt thùng quà giữa sân nhận `2 Lõi` + buff. Lõi phát sáng bay thành chuỗi phía sau đuôi xe.
  2. **Đánh đổi trực tiếp trên chỉ số xe:** Mỗi Lõi đang ôm cộng **`+12% sát thương vũ khí`** và **`+15 điểm/giây`** thưởng sinh tồn, **NHƯNG** làm **`-5% tốc độ tối đa`** (ôm 5 Lõi chậm đi 25%) và phát tín hiệu định vị (mũi tên viền màn hình + vương miện minimap) khiến toàn bộ 7 bot (`ai.ts`) ưu tiên truy đuổi. Chết sẽ **rơi 70% số Lõi** văng ra sân để xe khác cướp ngay.
  3. **Trạm Nộp Điểm (Extraction Zone) đặt xa ở 2 đầu sân Tây/Đông:** Cứ mỗi `25s`, 1 Trạm Nộp Điểm bật sáng trong `14s` luân phiên tại vùng khung thành Tây (`x ≈ -115`) hoặc Đông (`x ≈ +115`) — tận dụng đúng 2 vùng penalty đã vẽ sẵn trong `textures.ts:95`. Đứng trụ trong Trạm `2.5s` sẽ chốt toàn bộ Lõi thành điểm vĩnh viễn (`100 điểm/Lõi` + thưởng combo `+50` khi nộp `>= 3` Lõi) và hồi `40% HP`.
  4. **Kết hợp phân vùng đường nhựa (`+25%` tốc độ):** Ép người ôm Lõi chọn tuyến đường chạy xuyên sân — đi đường nhựa biên + bệ lò xo để bứt tốc nhanh nhưng dễ bị đón lõng, hay luồn qua bãi cỏ trung tâm mượn cột Pinball che đạn.
- **Quyết định khó khăn / đánh đổi trong vòng 5 giây tới:**
  > *"Mình đang ôm 4 Lõi ở giữa sân (bắn cực đau nhưng chậm hơn địch 20%), Trạm Nộp Điểm vừa mở ở tít đầu Đông (cách 115 đơn vị, còn 10 giây) và có 2 xe đang áp sát phía sau: mình có nên lách ra đường nhựa ngoài + đạp bệ lò xo để phóng thẳng sang Đông chốt 450 điểm vĩnh viễn (lộ hướng chạy, dễ bị bot ở đầu Đông đón đầu xả tên lửa trong 2.5s đứng trụ), hay bỏ qua Trạm này để giữ 4 Lõi tiếp tục giao tranh ăn điểm/giây nhưng chấp nhận rủi ro nổ tung mất sạch Lõi?"*

### Hướng 3 — Táo bạo (Đổi mạnh vòng lặp, khai thác đường đua bao quanh): "COMBAT LAP-RUSH — Đua Cổng Sinh Tồn Có Vũ Khí"
- **Thay đổi mạnh vòng lặp chơi:** Biến đấu trường `320 x 216` thành **vòng đua chiến đấu tốc độ cao** kết hợp đường đua vòng ngoài và đường tắt mạo hiểm bên trong:
  1. **Chuỗi 4 Cổng Năng Lượng (Checkpoints):** Đặt 4 cổng lớn nối thành vòng ngược chiều kim đồng hồ quanh sân `320 x 216`. Chạy qua đúng cổng tiếp theo nhận `+40` điểm, hồi `+35% Nitro`, và tăng **Hệ số Nhân Điểm (Combo x1 → x4)** áp dụng cho cả điểm Kill.
  2. **Đường tắt mạo hiểm (Risky Shortcut):** Vòng ngoài đường nhựa rộng, tốc độ cao nhưng quãng đường dài; cắt chéo qua sân cỏ trung tâm rút ngắn 35–40% quãng đường tới cổng kế tiếp nhưng phải băng qua 6 ô bẫy điện, 4 cần gạt và vùng hỏa lực giao cắt.
  3. **Phá nhịp & Luồng Gió Hút (Slipstream):** Xe chạy ngay sau đối thủ nhận `+20%` tốc độ hút gió để áp sát húc/bắn; bị hạ gục hoặc trúng choáng bẫy điện sẽ rớt toàn bộ Combo về `x1`.
- **Quyết định khó khăn / đánh đổi trong vòng 5 giây tới:**
  > *"Cổng kế tiếp nằm ở góc Đông-Bắc và mình đang kém xe hạng #1 khoảng 20 đơn vị với chuỗi Combo x3: mình có nên bẻ lái cắt chéo thẳng qua bãi cỏ giữa 2 cần gạt & ô bẫy điện đang nhấp nháy để cướp Cổng trước (nếu trúng bẫy sẽ choáng 0.8s, mất sạch Combo x3 và bị bắn nổ), hay bám đường nhựa ngoài giữ an toàn rồi dùng Railgun bắn làm chậm đối thủ?"*

---

## Bước 3: Narrative Designer (Thiết kế Tự sự gắn vào hành động)

*Nguyên tắc: Không viết cutscene hay đoạn văn giới thiệu dài dòng. Bối cảnh và động lực phải hiện trực tiếp qua quy luật sân đấu, nhãn HUD, bảng LED và micro-text.*

### Hướng 1 (Nâng đỡ Hướng 1 — Overdrive Lane & Nitro Quá Tải): **"APEX PROVING GROUNDS — Trường Thử Quá Tải"**
- **Thống nhất chủ đề:** Xóa sạch tàn dư lệch pha (`CHIBI CAR ARENA LIVE` ở `textures.ts:328`, `Giáp Nhựa Siêu Bền` ở `constants.ts:216`). Định vị sân `320 x 216` là **Trường Thử Nghiệm Xe Chiến Đấu Tốc Độ Cao**.
- **Tự sự qua địa hình & Micro-text:**
  - Khi xe lăn bánh lên vòng đường nhựa ngoài, cạnh thanh Nitro nháy badge ngắn **`OVERDRIVE LANE (+30% SPD)`**; khi vào cỏ đổi về **`KILL ZONE`**.
  - Gắn nhãn vai trò trực tiếp lên nameplate của 7 bot: `[CẢM TỬ] Solaris-04`, `[TỈA XA] Vortex-02`, `[CƯỚP QUÀ] Apex-07`. Khi 1 bot hạ gục người chơi, gắn thẻ đỏ **`[THÙ HẬN]`** lên đầu bot đó và bật 1 câu khiêu khích 3–4 chữ ở kill-feed (`"Solaris-04: Quá chậm!"`); hạ gục lại nhận `+50` điểm kèm chữ bảng LED `"PHỤC THÙ THÀNH CÔNG!"`.

### Hướng 2 (Nâng đỡ Hướng 2 — Bounty Core Xuyên Sân): **"APEX BOUNTY CIRCUIT — Cuộc Rượt Đuổi Lõi Năng Lượng"**
- **Bối cảnh gắn vào độ rộng sân:** Các tay đua tranh đoạt **Lõi Năng Lượng Độc Quyền (Apex Cores)** rơi giữa trường đua, rồi phải **phá vòng vây xuyên qua đấu trường `320 x 216`** để áp tải Lõi về **Trạm Thu Hồi (Extraction Zone)** ở 2 đầu Tây/Đông trước khi lưới điện sập xuống ở 30 giây cuối.
- **Tự sự qua môi trường & UI Micro-text:**
  - **Hiệu ứng quyền lực toàn sân:** Xe giữ nhiều Lõi nhất tự động mang danh hiệu **`MOST WANTED`**. Toàn bộ dải đèn LED viền tường sân (`neonMat` ở `src/scene/arena.ts:132`) đổi sang màu xe của kẻ đó; bảng LED khán đài Bắc hiển thị `"TRUY NÃ: [TÊN] ([X] LÕI) — ĐANG CHẠY VỀ TRẠM ĐÔNG!"`.
  - **Micro-text dẫn dắt hành động (tối đa 5–7 chữ):**
    - Mở Trạm: `"TRẠM THU HỒI MỞ: ĐẦU TÂY (14s)"`
    - Đang nạp: `"ĐANG CHUYỂN LÕI... 1.9s — GIỮ VỊ TRÍ!"` (kèm âm bíp tăng cao độ trong `synthAudio.ts`).
    - Cướp Lõi: `"CHẶN ĐẦU THÀNH CÔNG! +3 LÕI TỪ [TÊN]"` thay vì dòng chữ chung chung `"hạ gục"`.

### Hướng 3 (Nâng đỡ Hướng 3 — Combat Lap-Rush): **"APEX GRAND PRIX: NO RULES — Đường Đua Không Luật Lệ"**
- **Bối cảnh gắn vào vòng đua:** Giải đua sinh tồn không luật lệ phát sóng trực tiếp. Bảng LED cập nhật liên tục người đang giữ vòng dẫn đầu và chuỗi Combo (`"APEX-07: COMBO x4 — KHÔNG THỂ CẢN PHÁ!"`).
- **Micro-text trực tiếp theo lựa chọn tuyến đường:** Khi xe rẽ từ đường nhựa cắt chéo qua sân cỏ giữa các bẫy điện, HUD nháy dòng cảnh báo ngắn `"ĐƯỜNG TẮT NGUY HIỂM!"`; khi hất văng hoặc bắn nổ xe đang giữ hạng #1, banner hiện `"SOÁN NGÔI DẪN ĐẦU!"`.

---

## Bước 4: Pragmatic Game Director (Đạo diễn cắt Scope)

### 1. Bảng chấm điểm & Đánh giá kỹ thuật (Giữ nguyên sân `320 x 216`)

| Hướng cải tổ | Độ cuốn hút khác biệt (1–10) | Tính khả thi trên codebase (1–10) | Nhóm file cần sửa | Asset mới cần tạo? |
| :--- | :---: | :---: | :--- | :--- |
| **Hướng 1:** Phân vùng Asphalt/Turf + Nitro Quá Tải + Mũi tên định hướng + Nemesis | **6.5 / 10** | **9.5 / 10** | `constants.ts`, `physics.ts`, `weapons.ts`, `ai.ts`, `matchManager.ts`, `hud.ts`, `textures.ts` | **Không (0 asset)** |
| **Hướng 2:** Bounty Core (Rượt đuổi Lõi xuyên sân `320 x 216` + Trạm Nộp Tây/Đông + Phân vùng Asphalt/Turf) | **9.0 / 10** | **8.5 / 10** | `constants.ts`, `types.ts`, `physics.ts`, `weapons.ts`, `matchManager.ts`, `powerups.ts`, `ai.ts`, `arena.ts`, `floatingUI.ts`, `hud.ts`, `textures.ts`, `menus.ts` | **Không (0 file `.glb` — dùng hình khối Three.js sẵn có cho Lõi & Trạm Nộp)** |
| **Hướng 3:** Combat Lap-Rush (4 Cổng đua + Slipstream + Đường tắt) | **8.5 / 10** | **5.5 / 10** | Phải viết lại toàn bộ AI dẫn đường theo waypoint tuần tự (`ai.ts`) tránh kẹt 8 cột pinball/4 cần gạt, dựng hệ thống trạng thái Cổng/Combo cho 8 xe, cân bằng lại 4 vũ khí khi mọi xe chạy cùng 1 chiều | **Cần dựng thêm 4 khung Cổng 3D lớn + VFX Slipstream** |

### 2. Các ý tưởng "vẽ voi" cần cắt bỏ ngay
- **Cắt Hướng 3 (Combat Lap-Rush) ở giai đoạn này:** AI hiện tại trong `src/game/ai.ts` là Steering/FSM thuần không có pathfinding. Nếu ép 7 bot chạy theo thứ tự 4 cổng qua sân `320 x 216` có 8 cột Pinball và 4 cần gạt, bot sẽ dễ kẹt hoặc tách đàn quá xa nhau khiến nửa trận không có va chạm; chi phí làm lại AI và cân bằng vũ khí quá cao cho bản MVP.
- **Không thu nhỏ sân, không làm thêm map hay model `.glb` mới:** Sân `320 x 216` và 4 dòng xe hiện tại đã đủ tốt về hình ảnh; chỉ cần kích hoạt giá trị gameplay cho vòng đường nhựa ngoài và 2 vùng khung thành đã vẽ sẵn.
- **Không thêm hệ thống nâng cấp ngoài trận (garage/unlock) hay cutscene:** Tập trung toàn lực vào vòng lặp 3 phút trong trận.

### 3. Chốt phương án đáng làm nhất: **HƯỚNG 2 (BOUNTY CORE XUYÊN SÂN) + Phân vùng Asphalt/Turf & Gói vá lõi từ HƯỚNG 1**

**Lý do chọn:**
- **Biến kích thước sân `320 x 216` từ điểm yếu thành lợi thế độc nhất:** Có đủ không gian để người chơi dùng đường nhựa biên (`+25–30%` tốc độ) và 6 bệ lò xo thực hiện các pha rượt đuổi, bứt tốc và chặn đầu về Trạm Nộp Điểm Tây/Đông — cảm giác mà sân nhỏ không bao giờ tạo ra được.
- Giải quyết trọn vẹn cả 5 lỗ hổng ở Bước 1 với **0 file `.glb` mới** và giữ nguyên kiến trúc physics/arena hiện tại.

### 4. Lộ trình bản thử nghiệm nhỏ nhất (Vertical Slice / Playtest MVP — 5 hạng mục)

1. **Kích hoạt phân vùng sân `320 x 216`, đánh đổi Nitro/Drift & vá bug nâng cấp (`physics.ts`, `weapons.ts`, `matchManager.ts`, `constants.ts`):**
   - Giữ nguyên `ARENA 320 x 216`. Thêm luật **Overdrive Lane**: chạy trên vòng đường nhựa ngoài tăng `+30%` tốc độ tối đa và hồi Nitro `2x`.
   - Kích hoạt thật `DRIFT_GRIP` (cua gắt hồi `+25 Nitro/s`); bật Nitro tăng tốc & sát thương húc nhưng giảm 50% `turnSpeed` và tạm ngắt bắn xa.
   - Code đủ 2 chiêu Cấp 3 đang thiếu (Tank Nitro Shockwave, RC Electric Dash) và chặn thẻ `weapon_up` khỏi pool khi đạt Lv3.
2. **Hệ thống Lõi Năng Lượng (`types.ts`, `matchManager.ts`, `powerups.ts`):**
   - Thêm thuộc tính `cores` (tối đa `5`) vào `CarEntity`, gắn chuỗi lõi phát sáng bay sau đuôi xe bằng `OctahedronGeometry`/`SphereGeometry`.
   - Áp dụng đánh đổi trực tiếp: mỗi Lõi `+12% DMG`, `+15 điểm/giây`, `-5%` tốc độ tối đa. Khi chết rơi `70%` Lõi ra sân để bất kỳ ai lao vào cướp.
3. **Trạm Nộp Điểm luân phiên 2 đầu sân Tây/Đông (`powerups.ts` hoặc `hazards.ts`, `matchManager.ts`):**
   - Cứ mỗi `25s`, kích hoạt sáng rực 1 Trạm Nộp Điểm trong `14s` luân phiên giữa vùng khung thành Tây (`x ≈ -115`) và Đông (`x ≈ +115`).
   - Đứng trụ `2.5s` trong Trạm (có vòng tiến trình trực quan trên mặt sân) để chốt toàn bộ Lõi thành điểm vĩnh viễn (`100/Lõi` + thưởng combo `+50` khi nộp `>= 3` Lõi) và hồi `40% HP`.
4. **AI rượt đuổi tầm xa & Mũi tên định hướng ngoài khung hình (`ai.ts`, `hud.ts`):**
   - Mở tầm phát hiện thùng quà của AI từ `28` lên `140`; lập trình bot ưu tiên truy sát xe `Most Wanted` (`>= 3` Lõi), nhặt Lõi rơi trên sân và tự chạy về Trạm Nộp Điểm khi ôm `>= 2` Lõi.
   - Thêm **mũi tên chỉ hướng ven màn hình (off-screen indicators)** trên HUD chỉ về Trạm Nộp Điểm đang mở, Thùng quà và xe `Most Wanted` để người chơi luôn nắm rõ hướng hành động trên sân rộng.
5. **Đồng bộ Tự sự & Phản hồi Trực quan (`arena.ts`, `textures.ts`, `floatingUI.ts`, `hud.ts`, `menus.ts`):**
   - Xóa sạch nhãn cũ (`CHIBI CAR ARENA LIVE`, `Giáp Nhựa Siêu Bền`) sang chủ đề thống nhất `APEX BOUNTY CIRCUIT`.
   - Đổi màu dải đèn viền tường `arena.ts` theo màu xe `Most Wanted`, hiện badge `OVERDRIVE +30%` khi lên đường nhựa, số Lõi + Vương Miện trên minimap/nameplate, và micro-text trạng thái nạp Lõi / chặn đầu cướp Lõi trên bảng LED & banner.
