// Nintendo Switch controllers (Pro Controller, Joy-Con, compatible pads) read straight from HID.
//
// Steam and games that use SDL switch these pads into their "full" report mode (report 0x30),
// which the Windows joystick API can't read, so the overlay saw nothing while a game ran. Every
// handle opened on a HID device gets its own copy of each input report, so reading them here
// doesn't take the pad away from Steam or the game, and nothing is ever sent to the pad.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Threading;
using Microsoft.Win32.SafeHandles;

static class SwitchHid
{
    [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid g);
    [DllImport("hid.dll")] static extern bool HidD_GetAttributes(SafeFileHandle h, ref HIDD_ATTRIBUTES a);
    [DllImport("hid.dll")] static extern bool HidD_GetPreparsedData(SafeFileHandle h, out IntPtr data);
    [DllImport("hid.dll")] static extern bool HidD_FreePreparsedData(IntPtr data);
    [DllImport("hid.dll")] static extern int HidP_GetCaps(IntPtr data, out HIDP_CAPS caps);
    [DllImport("setupapi.dll", SetLastError = true)] static extern IntPtr SetupDiGetClassDevs(ref Guid g, IntPtr e, IntPtr p, int flags);
    [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiEnumDeviceInterfaces(IntPtr set, IntPtr info, ref Guid g, int i, ref SP_DEVICE_INTERFACE_DATA d);
    [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr set, ref SP_DEVICE_INTERFACE_DATA d, IntPtr detail, int size, out int need, IntPtr info);
    [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disposition, uint flags, IntPtr template);

    [StructLayout(LayoutKind.Sequential)] struct HIDD_ATTRIBUTES { public int Size; public ushort VendorID, ProductID, Version; }
    [StructLayout(LayoutKind.Sequential)]
    struct HIDP_CAPS
    {
        public ushort Usage, UsagePage, InputReportByteLength, OutputReportByteLength, FeatureReportByteLength;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 17)] public ushort[] Reserved;
        public ushort NumberLinkCollectionNodes, NumberInputButtonCaps, NumberInputValueCaps, NumberInputDataIndices,
            NumberOutputButtonCaps, NumberOutputValueCaps, NumberOutputDataIndices, NumberFeatureButtonCaps, NumberFeatureValueCaps, NumberFeatureDataIndices;
    }
    [StructLayout(LayoutKind.Sequential)] struct SP_DEVICE_INTERFACE_DATA { public int cbSize; public Guid InterfaceClassGuid; public int Flags; public IntPtr Reserved; }

    const ushort Nintendo = 0x057E;
    const uint GENERIC_READ = 0x80000000, SHARE_RW = 3, OPEN_EXISTING = 3;

    /** The latest state of one pad, in XInput terms. */
    public sealed class Pad
    {
        public string Path = "";
        public ushort Pid;
        public volatile bool Alive = true;
        public ushort Buttons; public byte LT, RT; public short LX, LY, RX, RY;
        public int Reports; public byte LastId;
        public readonly object Lock = new();
    }

    public const int Max = 4;
    static readonly Pad[] pads = new Pad[Max];
    static Thread scanner;
    static volatile bool running;

    /** True while at least one Switch pad is being read here (the joystick API then leaves them alone). */
    public static bool Active { get { lock (pads) { foreach (var p in pads) if (p != null && p.Alive) return true; } return false; } }

    public static void Start()
    {
        if (running) return;
        running = true;
        scanner = new Thread(Scan) { IsBackground = true, Name = "switch-hid" };
        scanner.Start();
    }

    public static void Stop() => running = false;

    /** Reads pad `slot` into an XInput-style state. Returns 0 when connected. */
    public static int Get(int slot, out ushort buttons, out byte lt, out byte rt, out short lx, out short ly, out short rx, out short ry)
    {
        buttons = 0; lt = rt = 0; lx = ly = rx = ry = 0;
        Pad p;
        lock (pads) p = pads[slot];
        if (p == null || !p.Alive) return 1167;
        lock (p.Lock) { buttons = p.Buttons; lt = p.LT; rt = p.RT; lx = p.LX; ly = p.LY; rx = p.RX; ry = p.RY; }
        return 0;
    }

    public static JsonArray Info()
    {
        var a = new JsonArray();
        lock (pads)
            foreach (var p in pads)
                if (p != null) a.Add(new JsonObject { ["pid"] = p.Pid.ToString("X4"), ["alive"] = p.Alive, ["reports"] = p.Reports, ["lastReport"] = "0x" + p.LastId.ToString("X2") });
        return a;
    }

    static void Scan()
    {
        while (running)
        {
            try
            {
                foreach (var path in DevicePaths())
                {
                    lock (pads) { bool known = false; foreach (var p in pads) if (p != null && p.Alive && p.Path == path) known = true; if (known) continue; }
                    TryOpen(path);
                }
            }
            catch { }
            for (int i = 0; i < 20 && running; i++) Thread.Sleep(100); // look for new pads every 2 s
        }
    }

    static IEnumerable<string> DevicePaths()
    {
        HidD_GetHidGuid(out var g);
        var set = SetupDiGetClassDevs(ref g, IntPtr.Zero, IntPtr.Zero, 0x12); // PRESENT | DEVICEINTERFACE
        if (set == new IntPtr(-1)) yield break;
        try
        {
            var d = new SP_DEVICE_INTERFACE_DATA { cbSize = Marshal.SizeOf<SP_DEVICE_INTERFACE_DATA>() };
            for (int i = 0; SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref g, i, ref d); i++)
            {
                SetupDiGetDeviceInterfaceDetail(set, ref d, IntPtr.Zero, 0, out int need, IntPtr.Zero);
                if (need <= 0) continue;
                var buf = Marshal.AllocHGlobal(need);
                try
                {
                    Marshal.WriteInt32(buf, IntPtr.Size == 8 ? 8 : 6);
                    if (!SetupDiGetDeviceInterfaceDetail(set, ref d, buf, need, out _, IntPtr.Zero)) continue;
                    var path = Marshal.PtrToStringUni(buf + 4);
                    // Nintendo's vendor id (057e) is in the path, as vid_057e (USB) or vid&0002057e (Bluetooth)
                    if (path != null && path.Contains("057e", StringComparison.OrdinalIgnoreCase)) yield return path;
                }
                finally { Marshal.FreeHGlobal(buf); }
            }
        }
        finally { SetupDiDestroyDeviceInfoList(set); }
    }

    static void TryOpen(string path)
    {
        var h = CreateFile(path, GENERIC_READ, SHARE_RW, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
        if (h.IsInvalid) return;
        var attr = new HIDD_ATTRIBUTES { Size = Marshal.SizeOf<HIDD_ATTRIBUTES>() };
        int len = 64;
        if (!HidD_GetAttributes(h, ref attr) || attr.VendorID != Nintendo) { h.Dispose(); return; }
        if (HidD_GetPreparsedData(h, out var pre))
        {
            if (HidP_GetCaps(pre, out var caps) == 0x110000 && caps.InputReportByteLength > 0) len = caps.InputReportByteLength;
            HidD_FreePreparsedData(pre);
        }
        int slot = -1;
        var pad = new Pad { Path = path, Pid = attr.ProductID };
        lock (pads) { for (int i = 0; i < Max; i++) if (pads[i] == null || !pads[i].Alive) { slot = i; pads[i] = pad; break; } }
        if (slot < 0) { h.Dispose(); return; }
        new Thread(() => Read(h, pad, len)) { IsBackground = true, Name = "switch-hid-read" }.Start();
    }

    static void Read(SafeFileHandle h, Pad pad, int len)
    {
        try
        {
            using var fs = new FileStream(h, FileAccess.Read, 0, false);
            var buf = new byte[Math.Max(len, 64)];
            while (running)
            {
                int n = fs.Read(buf, 0, len);
                if (n <= 0) break;
                Parse(pad, buf, n);
            }
        }
        catch { }
        finally { pad.Alive = false; h.Dispose(); }
    }

    // full mode: report 0x30 (also 0x21/0x31, which start the same way)
    // simple mode: report 0x3F
    static void Parse(Pad p, byte[] b, int n)
    {
        byte id = b[0];
        ushort bt = 0; byte lt = 0, rt = 0; short lx = 0, ly = 0, rx = 0, ry = 0;
        if ((id == 0x30 || id == 0x21 || id == 0x31) && n >= 12)
        {
            byte r = b[3], s = b[4], l = b[5];
            if ((r & 0x01) != 0) bt |= 0x8000; // Y
            if ((r & 0x02) != 0) bt |= 0x4000; // X
            if ((r & 0x04) != 0) bt |= 0x2000; // B
            if ((r & 0x08) != 0) bt |= 0x1000; // A
            if ((r & 0x40) != 0) bt |= 0x0200; // R
            if ((r & 0x80) != 0) rt = 255;     // ZR
            if ((s & 0x01) != 0) bt |= 0x0020; // −  (BACK)
            if ((s & 0x02) != 0) bt |= 0x0010; // +  (START)
            if ((s & 0x04) != 0) bt |= 0x0080; // right stick
            if ((s & 0x08) != 0) bt |= 0x0040; // left stick
            if ((s & 0x10) != 0) bt |= 0x0400; // Home
            if ((l & 0x01) != 0) bt |= 0x0002; // down
            if ((l & 0x02) != 0) bt |= 0x0001; // up
            if ((l & 0x04) != 0) bt |= 0x0008; // right
            if ((l & 0x08) != 0) bt |= 0x0004; // left
            if ((l & 0x40) != 0) bt |= 0x0100; // L
            if ((l & 0x80) != 0) lt = 255;     // ZL
            // sticks: 12-bit values, centre about 2048
            static short S12(int v) => (short)Math.Clamp((v - 2048) * 32767 / 1500, -32767, 32767);
            lx = S12(b[6] | ((b[7] & 0x0F) << 8)); ly = S12((b[7] >> 4) | (b[8] << 4));
            rx = S12(b[9] | ((b[10] & 0x0F) << 8)); ry = S12((b[10] >> 4) | (b[11] << 4));
        }
        else if (id == 0x3F && n >= 12)
        {
            byte a = b[1], c = b[2];
            if ((a & 0x01) != 0) bt |= 0x2000; // B
            if ((a & 0x02) != 0) bt |= 0x1000; // A
            if ((a & 0x04) != 0) bt |= 0x8000; // Y
            if ((a & 0x08) != 0) bt |= 0x4000; // X
            if ((a & 0x10) != 0) bt |= 0x0100; // L
            if ((a & 0x20) != 0) bt |= 0x0200; // R
            if ((a & 0x40) != 0) lt = 255;     // ZL
            if ((a & 0x80) != 0) rt = 255;     // ZR
            if ((c & 0x01) != 0) bt |= 0x0020; // −
            if ((c & 0x02) != 0) bt |= 0x0010; // +
            if ((c & 0x04) != 0) bt |= 0x0040; // left stick
            if ((c & 0x08) != 0) bt |= 0x0080; // right stick
            if ((c & 0x10) != 0) bt |= 0x0400; // Home
            switch (b[3]) // hat: 0 = up, clockwise, 8 = centre
            {
                case 0: bt |= 0x0001; break; case 1: bt |= 0x0001 | 0x0008; break;
                case 2: bt |= 0x0008; break; case 3: bt |= 0x0002 | 0x0008; break;
                case 4: bt |= 0x0002; break; case 5: bt |= 0x0002 | 0x0004; break;
                case 6: bt |= 0x0004; break; case 7: bt |= 0x0001 | 0x0004; break;
            }
            static short S16(int v, bool inv) { int d = v - 32768; if (inv) d = -d; return (short)Math.Clamp(d, -32767, 32767); }
            lx = S16(b[4] | (b[5] << 8), false); ly = S16(b[6] | (b[7] << 8), true);
            rx = S16(b[8] | (b[9] << 8), false); ry = S16(b[10] | (b[11] << 8), true);
        }
        else { p.Reports++; p.LastId = id; return; }
        lock (p.Lock) { p.Buttons = bt; p.LT = lt; p.RT = rt; p.LX = lx; p.LY = ly; p.RX = rx; p.RY = ry; }
        p.Reports++; p.LastId = id;
    }
}
