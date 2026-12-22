# Game Boy (DMG / CGB) & SameBoy v1.0.5 Architecture Breakdown

> Reference commit: `packages/sameboy` pinned to **`ea667ad79aa28409f034b1fd6da7304e1844750d`** (SameBoy v1.0.5).
> No upstream SameBoy files were modified.

---

## 1. System Bus & Memory Map (`0x0000–0xFFFF`)

### Plain-English Model
Think of the Game Boy's 16-bit address space like a switchboard with 65,536 numbered mailboxes. Not every mailbox points to plain RAM — some point to the game cartridge's ROM chips, some to video memory, some to controller buttons, and writes to the ROM area actually flip switches inside the cartridge to swap which slice of the game is currently plugged in.

### Full 16-bit Address Map

| Range | Size | Region | Notes |
| :--- | :--- | :--- | :--- |
| `0x0000–0x3FFF` | 16 KiB | **ROM Bank 0** | Usually fixed bank 0. On standard MBC1 in mode 1, `mbc_rom0_bank` can select `bank_high << 5` (`Core/mbc.c:58-60`). |
| `0x4000–0x7FFF` | 16 KiB | **ROM Bank X** | Switchable 16 KiB bank mapped through the cartridge's MBC (`read_mbc_rom`). |
| `0x8000–0x9FFF` | 8 KiB | **VRAM** | Tile data and tile maps. CGB exposes 2 banks selected via `VBK` (`0xFF4F`). |
| `0xA000–0xBFFF` | 8 KiB | **External SRAM / RTC** | Optional cartridge RAM (often battery-backed) or MBC3 real-time clock registers (`read_mbc_ram` / `write_mbc_ram`). |
| `0xC000–0xCFFF` | 4 KiB | **WRAM Bank 0** | Always fixed internal work RAM (`read_ram` / `write_ram`). |
| `0xD000–0xDFFF` | 4 KiB | **WRAM Bank X** | Bank 1 on DMG; switchable banks 1–7 on CGB via `SVBK` (`0xFF70`) (`read_banked_ram` / `write_banked_ram`). |
| `0xE000–0xFDFF` | 7.5 KiB | **Echo RAM** | Mirrors `0xC000–0xDDFF` directly in `read_map` / `write_map` (`0xEXXX` shares handlers with `0xCXXX`). |
| `0xFE00–0xFE9F` | 160 B | **OAM** | 40 sprite entries × 4 bytes each (`Y`, `X`, tile index, attributes). |
| `0xFEA0–0xFEFF` | 96 B | **Unusable** | Hardware-forbidden gap between OAM and I/O. |
| `0xFF00–0xFF7F` | 128 B | **I/O Registers** | Joypad (`0xFF00`), timers, interrupt flag `IF` (`0xFF0F`), APU (`NR10–WAV_END`), PPU (`LCDC`, `STAT`, `SCY/SCX`, `LY`, palettes), CGB speed/banking. |
| `0xFF80–0xFFFE` | 127 B | **HRAM** | Fast zero-page RAM accessible during OAM DMA (`read_high_memory` returns `gb->hram[addr - 0xFF80]`). |
| `0xFFFF` | 1 B | **IE Register** | Interrupt Enable mask (`gb->interrupt_enable`, `Core/memory.c:749-752`). |

### How SameBoy Routes Reads & Writes (`Core/memory.c`)
Rather than a massive `switch` on every access, SameBoy indexes two 16-entry function-pointer tables by the **top nibble (`addr >> 12`)**:
- `read_map[]` (`Core/memory.c:758-766`) called inside `GB_read_memory(gb, addr)` (`Core/memory.c:776`).
- `write_map[]` (`Core/memory.c:1805-1811`) called inside `GB_write_memory(gb, addr, value)` (`Core/memory.c:1821`).

Notable low-level behaviors handled right around those dispatch tables:
- **OAM DMA conflicts:** `is_addr_in_dma_use(gb, addr)` redirects reads/writes during active DMA (with separate CGB vs. DMG rules) because the CPU cannot freely access the bus currently driving DMA.
- **Open-bus decay:** Writes to main bus addresses `< 0xFF00` latch `gb->data_bus` and reset `gb->data_bus_decay_countdown` (`Core/memory.c:1829-1832`).
- **Debugger / cheat / hook points:** Watchpoints (when `GB_DISABLE_DEBUGGER` is not defined), `GB_apply_cheat`, and optional `read_memory_callback` / `write_memory_callback` run directly on the bus path.

### Memory Bank Controllers (`Core/mbc.c`)
The cartridge type byte at ROM header `0x0147` selects an entry in SameBoy's MBC descriptor table (`Core/mbc.c:10-35`). Writes into `0x0000–0x7FFF` invoke `write_mbc` to update internal bank latches rather than writing ROM:

- **MBC1 (`GB_MBC1`):** Combines a 5-bit `bank_low` with a 2-bit `bank_high` (`Core/mbc.c:52-63`). Because hardware forbids selecting bank 0 in the `0x4000–0x7FFF` window, SameBoy explicitly bumps `(mbc_rom_bank & 0x1F) == 0` up by 1 (so banks `0x00`, `0x20`, `0x40`, `0x60` remap to `+1`). In mode `1`, `bank_high` selects `mbc_ram_bank` and shifts `mbc_rom0_bank`. SameBoy also handles the alternate `GB_MBC1M_WIRING` multicart wiring (`Core/mbc.c:65-80`).
- **MBC3 (`GB_MBC3`):** Uses a full 7-bit ROM bank register (`& 0x7F` unless `gb->is_mbc30` is set for 8-bit MBC30 carts), remapping only bank `0` to `1` (`Core/mbc.c:88-97`). Its `ram_bank` also addresses optional RTC registers (`0x08–0x0C`).
- **MBC5 (`GB_MBC5`):** Supports up to 9-bit ROM banking (`rom_bank_low | (rom_bank_high << 8)`, `Core/mbc.c:98-102`) with **no** bank-0-to-1 quirk — bank `0` can be mapped into `0x4000–0x7FFF` directly. Variants add RAM, battery, and rumble motor control.

---

## 2. SM83 CPU & Cycle-Accurate Timing

### Plain-English Model
The SM83 is a small 8-bit processor (a hybrid cousin of the Z80 and Intel 8080) with a metronome ticking ~4.19 million times a second. Every instruction takes an exact number of beats, and SameBoy keeps the screen, sound chip, and timers locked to that exact beat rather than rushing ahead instruction by instruction.

### Registers & Flags (`Core/sm83_cpu.c`)
- **8-bit registers paired into 16-bit registers:** `AF`, `BC`, `DE`, `HL`.
- **Special 16-bit registers:** `SP` (stack pointer), `PC` (program counter).
- **Flags in `F` (upper nibble):** `Z` (Zero), `N` (Subtract), `H` (Half-carry, bit 3→4), `C` (Carry).

### Interrupts (`IME`, `IE`, `IF`)
- SameBoy checks pending interrupts via:
  ```c
  bool interrupt_pending = (gb->interrupt_enable & gb->io_registers[GB_IO_IF] & 0x1F);
  ```
  (`Core/sm83_cpu.c:395`).
- Bits 0–4 of `IE` (`0xFFFF`) and `IF` (`0xFF0F`) map in **strict hardware priority**:
  1. Bit 0 — **VBlank** (`0x0040`)
  2. Bit 1 — **STAT / LCD** (`0x0048`)
  3. Bit 2 — **Timer** (`0x0050`)
  4. Bit 3 — **Serial** (`0x0058`)
  5. Bit 4 — **Joypad** (`0x0060`)
- `IME` (Interrupt Master Enable) is toggled by `EI` (delayed by one instruction), `DI`, and `RETI`. When an interrupt fires, the CPU clears `IME`, pushes `PC`, clears the serviced `IF` bit, and jumps to its vector. When `IME == 0` and an interrupt is already pending, `HALT` exhibits the hardware **HALT bug** (failing to increment `PC` after waking).

### T-cycles vs. M-cycles & Timing (`Core/timing.c`)
- Base DMG oscillator frequency is **4.194304 MHz** (**T-cycles** / clock cycles).
- One **M-cycle** (machine cycle) is **4 T-cycles** (~1.048576 MHz). On CGB double-speed mode (`KEY1` / `0xFF4D`), the CPU runs at 2× speed (`8.388608 MHz`) while PPU/APU timing stays aligned to wall time.
- Stepping hardware sub-systems incrementally per M-cycle ensures mid-instruction bus accesses (e.g., reading `LY`, `STAT`, or `DIV` right as a transition happens) match real silicon.

---

## 3. PPU (Pixel Processing Unit) Pipeline

### Plain-English Model
Instead of drawing the whole screen in one instant flash, the PPU paints one horizontal line at a time — 144 visible rows of 160 pixels — then takes a brief break (VBlank) while the game safely updates graphics for the next frame.

### Scanline Timing & Modes (`Core/display.c`)
- Total lines per frame: **`LY = 0–153`** (`0–143` visible, `144–153` VBlank).
- Each scanline takes **456 T-cycles**, giving `154 × 456 = 70,224` T-cycles per frame (~59.7275 Hz on DMG/CGB).
- PPU Mode progression per visible scanline:
  1. **Mode 2 — OAM Scan** (~80 T-cycles): Scans all 40 OAM entries and buffers up to 10 sprites overlapping the current `LY`.
  2. **Mode 3 — Drawing / Pixel Transfer** (variable, ~172–289 T-cycles): Pushes pixels to the LCD through the FIFO pipeline; length varies with `SCX` fine scroll, window trigger, and sprites.
  3. **Mode 0 — HBlank** (remainder of the 456 T-cycles): Horizontal blanking period where VRAM/OAM are unlocked for CPU access.
  4. **Mode 1 — VBlank** (`LY = 144–153`): 10-line vertical blanking window; raises the VBlank interrupt (`IF` bit 0).

### Tile Data, Layers, Priority & FIFO
- **2bpp tiles:** Each 8×8 tile is 16 bytes (2 bytes per row, interleaved low/high bitplanes yielding color indices `0–3`).
- **Addressing (`LCDC` / `0xFF40`):**
  - Unsigned `0x8000` method or signed `0x8800` method for BG/Window tile indices.
  - Tile maps live at `0x9800–0x9BFF` or `0x9C00–0x9FFF`.
- **SameBoy FIFO (`Core/display.c:72-90`):** SameBoy models the hardware ring-buffer pixel FIFOs (`GB_fifo_t`, up to `GB_FIFO_LENGTH = 8` items) with `fifo_size`, `fifo_clear`, and `fifo_pop`, keeping background/window fetching and sprite mixing cycle-accurate.
- **Layer priority:**
  - DMG resolves sprite-vs-BG using the OAM `BG-over-OBJ` bit (non-zero BG pixel wins when set) and sprite-vs-sprite by lowest `X` coordinate (ties broken by OAM index).
  - CGB adds per-tile BG attribute priority and resolves sprite-vs-sprite purely by OAM order (unless running in DMG compatibility mode).
- **Framebuffer output:** SameBoy invokes the host-registered `GB_set_rgb_encode_callback(gb, callback)` (`Core/display.c:51`) to convert internal RGB values into whatever packed pixel format the frontend expects.

---

## 4. APU (Audio Processing Unit) & Joypad I/O

### Plain-English Model
The APU is a tiny 4-instrument chip synthesizer built into the CPU die, driven by a slow steady ticker derived from the system clock. The joypad is a 2×4 button grid: the game picks which half of the grid it wants to peek at, and pressed buttons pull their wire down to `0` (active-low).

### APU — 4 Channels + Frame Sequencer (`Core/apu.c`)
- **CH1 (Pulse + Sweep):** Square wave with selectable duty cycle, volume envelope, length counter, and hardware frequency sweep.
- **CH2 (Pulse):** Same as CH1 without frequency sweep.
- **CH3 (Wave):** Plays arbitrary 4-bit waveforms stored in Wave RAM (`0xFF30–0xFF3F`).
- **CH4 (Noise):** Pseudo-random noise generated via an LFSR (7-bit or 15-bit width) with envelope and length counter.
- **Frame Sequencer (`Core/apu.c:720-795`):** Driven by `gb->apu.div_divider` (clocked from falling edges of the `DIV` timer bit, ~512 Hz):
  - Length counters tick every 2 steps (`(div_divider & 1) == 1`, ~256 Hz).
  - CH1 frequency sweep ticks every 4 steps (`(div_divider & 3) == 3`, ~128 Hz).
  - Volume envelopes tick every 8 steps (`(div_divider & 7) == 7`, ~64 Hz).
- `GB_apu_run(gb, force)` (`Core/apu.c:885`) catches up audio synthesis lazily on register writes or sample reads rather than running expensive mixing on every single T-cycle.

### Joypad Matrix Polling (`0xFF00` / `Core/joypad.c`)
- The `JOYP` / `P1` register (`0xFF00`) is **active-low** (`0` = pressed/selected, `1` = released/deselected).
- The game writes bits 4–5 (`key_selection = (JOYP >> 4) & 3`, `Core/joypad.c:89`) to select which line to read on bits 0–3:
  - `key_selection == 2` (`P14 = 0`): **D-pad** (Right, Left, Up, Down). Note that SameBoy blocks impossible opposing directions by default when `!gb->illegal_inputs_allowed` (`Core/joypad.c:109-116`).
  - `key_selection == 1` (`P15 = 0`): **Action buttons** (A, B, Select, Start).
  - `key_selection == 3`: Neither line selected (`0x0F`, or SGB player ID).
  - `key_selection == 0`: Both lines OR'd together.
- Whenever any low nibble bit transitions from `1` → `0`, `GB_update_joyp` sets bit 4 of `IF` (`0x10`) to trigger the **Joypad interrupt** (`Core/joypad.c:136-140`).
- Frontends feed input through `GB_set_key_state(gb, index, pressed)` (`Core/joypad.c:161`).

---

## 5. How PuppetMon's WASM Wrapper Connects to SameBoy

In PuppetMon, [`packages/sameboy-wasm/wrapper.c`](../sameboy-wasm/wrapper.c) keeps `GB_gameboy_t` opaque behind generation-counted handles:
- Registers `rgba(...)` via `GB_set_rgb_encode_callback` to emit little-endian `0xAABBGGRR` bytes directly compatible with HTML5 `ImageData`.
- Bootstraps CPU registers straight to `PC = 0x100` (unmapping boot ROM via `0xFF50` and setting `KEY0`/`0xFF4C` for DMG compatibility on CGB) so no proprietary BIOS ROM is required.
- Disables debugger, cheats, rewind, and host-side timekeeping via `packages/sameboy-wasm/wasm-spike/build.rsp`, leaving the browser's `requestAnimationFrame` loop to pace `GB_run_frame` using `sb_frame_rate` and `sb_frame_duration_ms`.
- Routes browser keyboard events directly into `GB_set_key_state`.
