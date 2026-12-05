using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class Television : Form
{
    private bool windowFullscreen = true;
    private bool videoFullscreen;

    private void FitScreen()
    {
        bool fill = windowFullscreen || videoFullscreen;
        var monitor = Screen.FromHandle(Handle);
        FormBorderStyle = fill ? FormBorderStyle.None : FormBorderStyle.Sizable;
        if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;
        if (fill) Bounds = monitor.Bounds;
        else {
            Rectangle area = monitor.WorkingArea;
            area.Inflate(-area.Width / 10, -area.Height / 10);
            Bounds = area;
        }
        TopMost = fill && ContainsFocus;
    }

    private const string Home = "http://localhost:8080/tv";
    private readonly WebView2 view = new WebView2();
    private readonly Label status = new Label();
    private readonly System.Windows.Forms.Timer retry = new System.Windows.Forms.Timer { Interval = 3000 };

    [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
    // Keep a small message window alive after the TV is closed. Windows delivers the
    // remote shortcut here even while another application has keyboard focus.
    private sealed class TvSession : ApplicationContext
    {
        private Television television;
        private readonly HotkeyWindow input;
        internal TvSession()
        {
            input = new HotkeyWindow(Open);
            Open();
        }
        private void Open()
        {
            if (television == null || television.IsDisposed)
            {
                television = new Television();
                television.Show();
            }
            if (television.WindowState == FormWindowState.Minimized)
                television.WindowState = FormWindowState.Normal;
            television.BringToFront();
            television.Activate();
            if (!television.status.Visible) television.view.Focus();
        }
        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                input.Dispose();
                if (television != null) television.Dispose();
            }
            base.Dispose(disposing);
        }
    }

    private sealed class HotkeyWindow : NativeWindow, IDisposable
    {
        private const string Caption = "CineIsle.Television.Hotkey";
        private const int WakeMessage = 0x8001;
        private const int HotkeyId = 1;
        private readonly Action open;
        [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr h, int id, uint modifiers, uint key);
        [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr h, int id);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
        [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(uint pid);

        internal HotkeyWindow(Action openTv)
        {
            open = openTv;
            CreateHandle(new CreateParams { Caption = Caption, Parent = new IntPtr(-3) });
            // MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_F10.
            if (!RegisterHotKey(Handle, HotkeyId, 0x4003, 0x79))
                MessageBox.Show("Ctrl+Alt+F10 已被占用，请释放快捷键并重新启动映屿电视。", "映屿电视");
        }
        internal static void WakeExisting()
        {
            var h = FindWindowEx(new IntPtr(-3), IntPtr.Zero, null, Caption);
            if (h == IntPtr.Zero) return;
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            AllowSetForegroundWindow(pid);
            PostMessage(h, WakeMessage, IntPtr.Zero, IntPtr.Zero);
        }
        protected override void WndProc(ref Message m)
        {
            if ((m.Msg == 0x0312 && m.WParam.ToInt32() == HotkeyId) || m.Msg == WakeMessage)
                open();
            else base.WndProc(ref m);
        }
        public void Dispose()
        {
            UnregisterHotKey(Handle, HotkeyId);
            DestroyHandle();
        }
    }

    [STAThread]
    public static void Main()
    {
        bool first;
        using (var instance = new Mutex(true, @"Local\CineIsle.Television", out first))
        {
            if (!first) { HotkeyWindow.WakeExisting(); return; }
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var session = new TvSession()) Application.Run(session);
        }
    }

    private Television()
    {
        Text = "映屿电视 · CineIsle";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.FromArgb(11, 11, 14);
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Bounds = Screen.FromPoint(Cursor.Position).Bounds;
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        status.Dock = DockStyle.Fill;
        status.TextAlign = ContentAlignment.MiddleCenter;
        status.ForeColor = Color.White;
        status.BackColor = BackColor;
        status.Font = new Font("Microsoft YaHei UI", 20);
        status.Text = "正在打开映屿电视…";
        Controls.Add(view);
        Controls.Add(status);
        status.BringToFront();
        retry.Tick += delegate { retry.Stop(); view.CoreWebView2.Navigate(Home); };
        Shown += Initialize;
        Activated += delegate {
            if (windowFullscreen || videoFullscreen) {
                Bounds = Screen.FromHandle(Handle).Bounds;
                TopMost = true;
            }
            if (!status.Visible) view.Focus();
        };
        Deactivate += delegate { TopMost = false; };
        FormClosed += delegate { retry.Dispose(); };
    }

    private static bool IsTv(string address)
    {
        Uri uri;
        return Uri.TryCreate(address, UriKind.Absolute, out uri)
            && uri.Scheme == "http" && uri.Host == "localhost" && uri.Port == 8080
            && (uri.AbsolutePath == "/tv" || uri.AbsolutePath.StartsWith("/tv/", StringComparison.Ordinal));
    }

    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "CineIsle", "TV", "Profile");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            await view.EnsureCoreWebView2Async(environment);
            var core = view.CoreWebView2;
            bool bluetoothAudio = File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "bluetooth-audio"));
            if (bluetoothAudio)
            {
                // Grant only output-device selection, only to this app's local origin.
                try {
                    await core.CallDevToolsProtocolMethodAsync("Browser.setPermission",
                        "{\"permission\":{\"name\":\"speaker-selection\"},\"setting\":\"granted\",\"origin\":\"http://localhost:8080\"}");
                } catch (System.Runtime.InteropServices.COMException) {
                    // The player reports an unavailable audio output on an older runtime.
                }
            }
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.ContainsFullScreenElementChanged += delegate {
                videoFullscreen = core.ContainsFullScreenElement;
                FitScreen();
            };
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs e)
            {
                if (!IsTv(e.Uri)) e.Cancel = true;
            };
            core.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs e)
            {
                e.Handled = true;
                if (IsTv(e.Uri)) core.Navigate(e.Uri);
            };
            core.WebMessageReceived += delegate(object s, CoreWebView2WebMessageReceivedEventArgs e)
            {
                if (!IsTv(e.Source)) return;
                if (e.WebMessageAsJson == "\"close-tv\"") Close();
                if (e.WebMessageAsJson == "\"video-enter\"" || e.WebMessageAsJson == "\"video-leave\"") {
                    videoFullscreen = e.WebMessageAsJson == "\"video-enter\"";
                    FitScreen();
                }
                if (e.WebMessageAsJson == "\"window-fullscreen\"") {
                    windowFullscreen = !windowFullscreen;
                    FitScreen();
                }
            };
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "if (window === top && location.origin === 'http://localhost:8080') " +
                "{window.closeCineIsleTV = () => window.chrome.webview.postMessage('close-tv');" +
                "window.cineIsleVideoFullscreen = on => window.chrome.webview.postMessage(on ? 'video-enter' : 'video-leave');" +
                (bluetoothAudio ? "window.cineIsleBluetoothAudio = true;" : "") +
                "window.addEventListener('keydown', e => { if(e.key !== 'F11' || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;" +
                "e.preventDefault(); if (!e.repeat) window.chrome.webview.postMessage('window-fullscreen'); });}");
            core.NavigationCompleted += delegate(object s, CoreWebView2NavigationCompletedEventArgs e)
            {
                if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                if (!e.IsSuccess || e.HttpStatusCode >= 400)
                {
                    status.Text = "正在等待本机 CineIsle 服务…";
                    status.Show();
                    status.BringToFront();
                    retry.Start();
                    return;
                }
                retry.Stop();
                status.Hide();
                view.Focus();
            };
            core.Navigate(Home);
        }
        catch (Exception ex)
        {
            status.Text = "电视窗口启动失败\n" + ex.Message;
        }
    }
}
