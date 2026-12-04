// Mouse buttons and wheel for the overlay while it is shown without focus.
//
// The overlay doesn't take focus from the game, and Windows then never hands it clicks or the
// wheel (Chromium drops them so the window can't be activated). A low-level mouse hook sees them
// anyway; the ones that land on the overlay are reported to the app, which feeds them into the
// page. Nothing is blocked or changed here: the hook only watches.
using System;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using System.Threading;

static class MouseHook
{
    delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct MSLLHOOKSTRUCT { public POINT pt; public int mouseData, flags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr w, l; public int time; public POINT pt; }

    [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr mod, uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint thread, uint msg, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);

    const int WH_MOUSE_LL = 14;
    const int WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_RBUTTONDOWN = 0x204, WM_RBUTTONUP = 0x205,
        WM_MBUTTONDOWN = 0x207, WM_MBUTTONUP = 0x208, WM_MOUSEWHEEL = 0x20A, WM_MOUSEHWHEEL = 0x20E;
    const uint WM_QUIT = 0x12;

    static readonly object Gate = new();
    static Thread thread;
    static uint threadId;
    static HookProc proc; // kept alive while hooked
    static volatile int rx, ry, rw, rh; // the overlay, in physical screen pixels
    static volatile int held;            // buttons pressed on the overlay (bit 0 left, 1 right, 2 middle)
    static readonly BlockingCollection<JsonObject> Out = new();
    static Thread sender;

    /** Starts (or moves) watching the given screen rectangle; `on: false` stops. */
    public static JsonObject Set(JsonObject r)
    {
        bool on = r["on"]?.GetValue<bool>() ?? false;
        lock (Gate)
        {
            if (on)
            {
                rx = r["x"]!.GetValue<int>(); ry = r["y"]!.GetValue<int>(); rw = r["w"]!.GetValue<int>(); rh = r["h"]!.GetValue<int>();
                if (sender == null) { sender = new Thread(Send) { IsBackground = true, Name = "mousehook-send" }; sender.Start(); }
                if (thread == null)
                {
                    var ready = new ManualResetEventSlim();
                    thread = new Thread(() => Run(ready)) { IsBackground = true, Name = "mousehook" };
                    thread.Start();
                    ready.Wait(2000);
                }
            }
            else if (thread != null)
            {
                PostThreadMessage(threadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero);
                thread.Join(1000);
                thread = null;
                held = 0;
            }
        }
        return new JsonObject();
    }

    // events are written from their own thread: the hook must return quickly or Windows drops it
    static void Send() { foreach (var o in Out.GetConsumingEnumerable()) Program.Event(o); }

    static void Run(ManualResetEventSlim ready)
    {
        threadId = GetCurrentThreadId();
        proc = Hook;
        var h = SetWindowsHookEx(WH_MOUSE_LL, proc, GetModuleHandle(null), 0);
        ready.Set();
        if (h == IntPtr.Zero) return;
        while (GetMessage(out var m, IntPtr.Zero, 0, 0) > 0) { }
        UnhookWindowsHookEx(h);
    }

    static bool Inside(POINT p) => p.X >= rx && p.Y >= ry && p.X < rx + rw && p.Y < ry + rh;

    static IntPtr Hook(int code, IntPtr w, IntPtr l)
    {
        if (code >= 0)
        {
            var d = Marshal.PtrToStructure<MSLLHOOKSTRUCT>(l);
            int msg = w.ToInt32();
            string t = null, b = null;
            int bit = 0;
            switch (msg)
            {
                case WM_LBUTTONDOWN: t = "down"; b = "left"; bit = 1; break;
                case WM_LBUTTONUP: t = "up"; b = "left"; bit = 1; break;
                case WM_RBUTTONDOWN: t = "down"; b = "right"; bit = 2; break;
                case WM_RBUTTONUP: t = "up"; b = "right"; bit = 2; break;
                case WM_MBUTTONDOWN: t = "down"; b = "middle"; bit = 4; break;
                case WM_MBUTTONUP: t = "up"; b = "middle"; bit = 4; break;
                case WM_MOUSEWHEEL: t = "wheel"; break;
                case WM_MOUSEHWHEEL: t = "hwheel"; break;
                case WM_MOUSEMOVE: if (held != 0) t = "move"; break; // only drags: plain moves already reach the page
            }
            bool inside = Inside(d.pt);
            // a press counts if it starts on the overlay; its moves and release follow wherever they go
            if (t == "down" && !inside) t = null;
            if (t == "up" && (held & bit) == 0) t = null;
            if ((t == "wheel" || t == "hwheel") && !inside) t = null;
            if (t != null)
            {
                if (t == "down") held |= bit;
                if (t == "up") held &= ~bit;
                var o = new JsonObject { ["ev"] = "mouse", ["t"] = t, ["x"] = d.pt.X, ["y"] = d.pt.Y, ["held"] = held };
                if (b != null) o["b"] = b;
                if (t == "wheel" || t == "hwheel") o["d"] = (short)((d.mouseData >> 16) & 0xFFFF);
                Out.Add(o);
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, w, l);
    }
}
