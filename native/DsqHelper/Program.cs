// DsqHelper — native side of DictSquared.
// Talks JSON lines over stdin/stdout with the Electron main process.
//
// Requests  (one per line):  {"id":1,"cmd":"ocr", ...}
// Responses (one per line):  {"id":1,"ok":true, ...}   or {"id":1,"ok":false,"error":"..."}
// Events    (one per line):  {"ev":"pad", ...}
//
// Commands
//   ocr      {x,y,w,h (physical px), lang, scale, savePath?}  capture the screen rect and run Windows OCR
//   capture  {x,y,w,h, savePath}                               capture only (backdrop image)
//   fg       {}                                                foreground window handle + rect
//   focus    {hwnd}                                            bring a window to the foreground
//   langs    {}                                                OCR languages installed in Windows
//   pad      {enabled, analog}                                 start/stop controller polling
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

static class Program
{
    static readonly object OutLock = new();
    static Stream stdout;

    static void Send(JsonObject o)
    {
        var bytes = Encoding.UTF8.GetBytes(o.ToJsonString() + "\n");
        lock (OutLock) { stdout.Write(bytes); stdout.Flush(); }
    }

    static async Task Main()
    {
        Console.InputEncoding = Encoding.UTF8;
        stdout = Console.OpenStandardOutput();
        Send(new JsonObject { ["ev"] = "ready", ["pid"] = Environment.ProcessId });
        var stdin = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8);
        string line;
        while ((line = await stdin.ReadLineAsync()) != null)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            JsonObject req;
            try { req = JsonNode.Parse(line)!.AsObject(); } catch { continue; }
            _ = Task.Run(async () =>
            {
                var id = req["id"]?.GetValue<int>() ?? 0;
                try
                {
                    var res = await Handle(req);
                    res["id"] = id; res["ok"] = true;
                    Send(res);
                }
                catch (Exception ex)
                {
                    Send(new JsonObject { ["id"] = id, ["ok"] = false, ["error"] = ex.Message });
                }
            });
        }
        Gamepad.Stop();
    }

    static async Task<JsonObject> Handle(JsonObject r)
    {
        switch (r["cmd"]?.GetValue<string>())
        {
            case "ocr": return await Ocr.Run(r);
            case "capture": return Capture.Save(r);
            case "fg": return Win.Foreground();
            case "focus": return Win.Focus(r["hwnd"]!.GetValue<long>());
            case "langs":
                var a = new JsonArray();
                foreach (var l in OcrEngine.AvailableRecognizerLanguages) a.Add(l.LanguageTag);
                return new JsonObject { ["langs"] = a };
            case "pad":
                Gamepad.Configure(r["enabled"]?.GetValue<bool>() ?? true, r["analog"]?.GetValue<bool>() ?? false);
                return new JsonObject();
            case "ping": return new JsonObject { ["pong"] = true };
            default: throw new Exception("unknown command");
        }
    }

    internal static void Event(JsonObject o) => Send(o);
}

// ------------------------------------------------------------------------------------------------
// Screen capture (GDI BitBlt of the desktop, physical pixels)
// ------------------------------------------------------------------------------------------------
static class Capture
{
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr hdc, int x, int y, int w, int h, IntPtr src, int sx, int sy, int rop);
    const int SRCCOPY = 0x00CC0020, CAPTUREBLT = 0x40000000;

    public static Bitmap Grab(int x, int y, int w, int h)
    {
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
        using var g = Graphics.FromImage(bmp);
        var dst = g.GetHdc();
        var src = GetDC(IntPtr.Zero);
        try { BitBlt(dst, 0, 0, w, h, src, x, y, SRCCOPY | CAPTUREBLT); }
        finally { ReleaseDC(IntPtr.Zero, src); g.ReleaseHdc(dst); }
        return bmp;
    }

    public static void SaveJpeg(Bitmap bmp, string path, long quality = 88)
    {
        var enc = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
        using var p = new EncoderParameters(1);
        p.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, quality);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        bmp.Save(tmp, enc, p);
        File.Move(tmp, path, true);
    }

    public static JsonObject Save(JsonObject r)
    {
        int x = r["x"]!.GetValue<int>(), y = r["y"]!.GetValue<int>(), w = r["w"]!.GetValue<int>(), h = r["h"]!.GetValue<int>();
        using var bmp = Grab(x, y, w, h);
        SaveJpeg(bmp, r["savePath"]!.GetValue<string>());
        return new JsonObject { ["w"] = w, ["h"] = h };
    }
}

// ------------------------------------------------------------------------------------------------
// OCR (Windows.Media.Ocr, fully offline; needs the Japanese OCR language pack)
// ------------------------------------------------------------------------------------------------
static class Ocr
{
    static readonly Dictionary<string, OcrEngine> Engines = new();

    static OcrEngine Engine(string lang)
    {
        lock (Engines)
        {
            if (Engines.TryGetValue(lang, out var e)) return e;
            e = OcrEngine.TryCreateFromLanguage(new Language(lang))
                ?? throw new Exception($"OCR language '{lang}' is not installed in Windows (Settings → Time & language → Language → add Japanese, with the OCR feature)");
            Engines[lang] = e;
            return e;
        }
    }

    static SoftwareBitmap ToSoftwareBitmap(Bitmap bmp)
    {
        var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
        var data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var bytes = new byte[data.Stride * data.Height];
            Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
            if (data.Stride != bmp.Width * 4)
            {
                var packed = new byte[bmp.Width * 4 * bmp.Height];
                for (int row = 0; row < bmp.Height; row++) Buffer.BlockCopy(bytes, row * data.Stride, packed, row * bmp.Width * 4, bmp.Width * 4);
                bytes = packed;
            }
            return SoftwareBitmap.CreateCopyFromBuffer(bytes.AsBuffer(), BitmapPixelFormat.Bgra8, bmp.Width, bmp.Height, BitmapAlphaMode.Premultiplied);
        }
        finally { bmp.UnlockBits(data); }
    }

    public static async Task<JsonObject> Run(JsonObject r)
    {
        var sw = Stopwatch.StartNew();
        int x = r["x"]!.GetValue<int>(), y = r["y"]!.GetValue<int>(), w = r["w"]!.GetValue<int>(), h = r["h"]!.GetValue<int>();
        var lang = r["lang"]?.GetValue<string>() ?? "ja";
        double scale = r["scale"]?.GetValue<double>() ?? 1.0;
        var engine = Engine(lang);
        using var shot = Capture.Grab(x, y, w, h);
        // live reading: a tiny greyscale thumbnail tells whether anything changed since the last read
        string sig = null;
        if (r["sig"]?.GetValue<bool>() == true)
        {
            sig = Signature(shot);
            var prev = r["prevSig"]?.GetValue<string>();
            if (prev != null && Same(prev, sig)) return new JsonObject { ["same"] = true, ["sig"] = sig, ["ms"] = sw.ElapsedMilliseconds };
        }
        var save = r["savePath"]?.GetValue<string>();
        if (!string.IsNullOrEmpty(save)) Capture.SaveJpeg(shot, save);

        // Windows OCR reads small text much better when it is scaled up; stay under the engine's size limit.
        uint max = OcrEngine.MaxImageDimension;
        scale = Math.Min(scale, Math.Min(max / (double)w, max / (double)h));
        if (scale < 0.25) scale = 0.25;
        Bitmap work = shot;
        if (Math.Abs(scale - 1.0) > 0.01)
        {
            work = new Bitmap((int)(w * scale), (int)(h * scale), PixelFormat.Format32bppArgb);
            using var g = Graphics.FromImage(work);
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.DrawImage(shot, 0, 0, work.Width, work.Height);
        }
        long tCap = sw.ElapsedMilliseconds;
        OcrResult res;
        using (var sb = ToSoftwareBitmap(work)) res = await engine.RecognizeAsync(sb);
        if (!ReferenceEquals(work, shot)) work.Dispose();

        var lines = new JsonArray();
        foreach (var l in res.Lines)
        {
            var words = new JsonArray();
            foreach (var wd in l.Words)
            {
                var b = wd.BoundingRect;
                words.Add(new JsonObject
                {
                    ["t"] = wd.Text,
                    ["x"] = Math.Round(b.X / scale, 1), ["y"] = Math.Round(b.Y / scale, 1),
                    ["w"] = Math.Round(b.Width / scale, 1), ["h"] = Math.Round(b.Height / scale, 1),
                });
            }
            lines.Add(new JsonObject { ["words"] = words });
        }
        return new JsonObject
        {
            ["lines"] = lines,
            ["angle"] = res.TextAngle ?? 0,
            ["w"] = w, ["h"] = h,
            ["ms"] = sw.ElapsedMilliseconds, ["captureMs"] = tCap,
            ["sig"] = sig,
        };
    }

    const int SigW = 128, SigH = 72;

    /** Average brightness of a 128×72 grid over the frame, base64. Small enough to compare every tick. */
    static string Signature(Bitmap bmp)
    {
        var data = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var row = new byte[data.Stride];
            var sum = new long[SigW * SigH];
            var cnt = new int[SigW * SigH];
            for (int y = 0; y < bmp.Height; y += 2)
            {
                Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, data.Stride);
                int cy = y * SigH / bmp.Height;
                for (int x = 0; x < bmp.Width; x += 2)
                {
                    int i = x * 4, c = cy * SigW + x * SigW / bmp.Width;
                    sum[c] += (row[i] * 29 + row[i + 1] * 150 + row[i + 2] * 77) >> 8;
                    cnt[c]++;
                }
            }
            var o = new byte[SigW * SigH];
            for (int i = 0; i < o.Length; i++) o[i] = (byte)(cnt[i] > 0 ? sum[i] / cnt[i] : 0);
            return Convert.ToBase64String(o);
        }
        finally { bmp.UnlockBits(data); }
    }

    /** True when no cell changed by more than a hair (a still frame compares exactly equal). */
    static bool Same(string a, string b)
    {
        if (a == b) return true;
        byte[] x, y;
        try { x = Convert.FromBase64String(a); y = Convert.FromBase64String(b); } catch { return false; }
        if (x.Length != y.Length) return false;
        for (int i = 0; i < x.Length; i++) if (Math.Abs(x[i] - y[i]) > 2) return false;
        return true;
    }
}

// ------------------------------------------------------------------------------------------------
// Windows: foreground window, focus stealing that works from a background process
// ------------------------------------------------------------------------------------------------
static class Win
{
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

    public static JsonObject Foreground()
    {
        var h = GetForegroundWindow();
        GetWindowRect(h, out var r);
        GetWindowThreadProcessId(h, out var pid);
        var sb = new StringBuilder(256);
        GetWindowText(h, sb, 256);
        string exe = "";
        try { exe = Process.GetProcessById((int)pid).ProcessName; } catch { }
        return new JsonObject
        {
            ["hwnd"] = h.ToInt64(), ["pid"] = pid, ["title"] = sb.ToString(), ["exe"] = exe,
            ["x"] = r.L, ["y"] = r.T, ["w"] = r.R - r.L, ["h"] = r.B - r.T,
        };
    }

    public static JsonObject Focus(long hwnd)
    {
        var h = new IntPtr(hwnd);
        if (!IsWindow(h)) return new JsonObject { ["focused"] = false };
        if (IsIconic(h)) ShowWindow(h, 9 /* SW_RESTORE */);
        var fg = GetForegroundWindow();
        uint fgThread = GetWindowThreadProcessId(fg, out _);
        uint me = GetCurrentThreadId();
        bool attached = fgThread != me && AttachThreadInput(me, fgThread, true);
        try
        {
            BringWindowToTop(h);
            SetForegroundWindow(h);
            SetFocus(h);
        }
        finally { if (attached) AttachThreadInput(me, fgThread, false); }
        return new JsonObject { ["focused"] = GetForegroundWindow() == h };
    }
}

// ------------------------------------------------------------------------------------------------
// Controllers (XInput, read globally so it works while a game has focus)
// ------------------------------------------------------------------------------------------------
static class Gamepad
{
    [StructLayout(LayoutKind.Sequential)]
    struct XState { public uint Packet; public ushort Buttons; public byte LT, RT; public short LX, LY, RX, RY; }

    [DllImport("xinput1_4.dll", EntryPoint = "#100")] static extern int XInputGetStateEx(int i, out XState s);
    [DllImport("xinput1_4.dll", EntryPoint = "XInputGetState")] static extern int XInputGetState(int i, out XState s);

    static readonly (ushort mask, string name)[] Buttons =
    {
        (0x0001, "DPAD_UP"), (0x0002, "DPAD_DOWN"), (0x0004, "DPAD_LEFT"), (0x0008, "DPAD_RIGHT"),
        (0x0010, "START"), (0x0020, "BACK"), (0x0040, "LS"), (0x0080, "RS"),
        (0x0100, "LB"), (0x0200, "RB"), (0x0400, "GUIDE"),
        (0x1000, "A"), (0x2000, "B"), (0x4000, "X"), (0x8000, "Y"),
    };

    static Thread thread;
    static volatile bool running, analog;
    static bool useEx = true;

    public static void Configure(bool enabled, bool wantAnalog)
    {
        analog = wantAnalog;
        if (enabled && !running)
        {
            running = true;
            thread = new Thread(Loop) { IsBackground = true, Name = "xinput" };
            thread.Start();
        }
        else if (!enabled) running = false;
    }

    public static void Stop() => running = false;

    static int Get(int i, out XState s)
    {
        if (useEx)
        {
            try { return XInputGetStateEx(i, out s); }
            catch { useEx = false; }
        }
        try { return XInputGetState(i, out s); }
        catch { s = default; return 1167; }
    }

    static HashSet<string> Pressed(in XState s)
    {
        var set = new HashSet<string>();
        foreach (var (m, n) in Buttons) if ((s.Buttons & m) != 0) set.Add(n);
        if (s.LT > 128) set.Add("LT");
        if (s.RT > 128) set.Add("RT");
        const short T = 16000;
        if (s.LY > T) set.Add("LS_UP"); if (s.LY < -T) set.Add("LS_DOWN");
        if (s.LX < -T) set.Add("LS_LEFT"); if (s.LX > T) set.Add("LS_RIGHT");
        if (s.RY > T) set.Add("RS_UP"); if (s.RY < -T) set.Add("RS_DOWN");
        if (s.RX < -T) set.Add("RS_LEFT"); if (s.RX > T) set.Add("RS_RIGHT");
        return set;
    }

    static double Axis(short v)
    {
        double d = v / 32767.0;
        const double dz = 0.18;
        if (Math.Abs(d) < dz) return 0;
        return Math.Sign(d) * (Math.Abs(d) - dz) / (1 - dz);
    }

    static void Loop()
    {
        var prev = new HashSet<string>[4];
        var connected = new bool[4];
        int tick = 0;
        while (running)
        {
            for (int i = 0; i < 4; i++)
            {
                // probing disconnected pads is slow, so only every ~second
                if (!connected[i] && tick % 60 != 0) continue;
                int rc = Get(i, out var s);
                bool now = rc == 0;
                if (now != connected[i])
                {
                    connected[i] = now;
                    Program.Event(new JsonObject { ["ev"] = now ? "padConnected" : "padDisconnected", ["pad"] = i });
                    if (!now) prev[i] = null;
                }
                if (!now) continue;
                var cur = Pressed(s);
                var old = prev[i] ?? new HashSet<string>();
                var down = cur.Except(old).ToArray();
                var up = old.Except(cur).ToArray();
                if (down.Length > 0 || up.Length > 0)
                {
                    Program.Event(new JsonObject
                    {
                        ["ev"] = "pad", ["pad"] = i,
                        ["down"] = new JsonArray(down.Select(d => (JsonNode)d).ToArray()),
                        ["up"] = new JsonArray(up.Select(d => (JsonNode)d).ToArray()),
                        ["held"] = new JsonArray(cur.Select(d => (JsonNode)d).ToArray()),
                    });
                }
                prev[i] = cur;
                if (analog)
                {
                    double lx = Axis(s.LX), ly = Axis(s.LY), rx = Axis(s.RX), ry = Axis(s.RY);
                    if (lx != 0 || ly != 0 || rx != 0 || ry != 0)
                        Program.Event(new JsonObject { ["ev"] = "axes", ["pad"] = i, ["lx"] = Math.Round(lx, 3), ["ly"] = Math.Round(ly, 3), ["rx"] = Math.Round(rx, 3), ["ry"] = Math.Round(ry, 3) });
                }
            }
            tick++;
            Thread.Sleep(16);
        }
    }
}
