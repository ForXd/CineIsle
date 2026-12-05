using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class Television : Form
{
    private const string Home = "http://localhost:8080/tv";
    private readonly WebView2 view = new WebView2();
    private readonly Label status = new Label();
    private readonly System.Windows.Forms.Timer retry = new System.Windows.Forms.Timer { Interval = 3000 };

    [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr window, int command);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);

    [STAThread]
    public static void Main()
    {
        bool first;
        using (var instance = new Mutex(true, @"Local\CineIsle.Television", out first))
        {
            if (!first)
            {
                using (var self = Process.GetCurrentProcess())
                foreach (var other in Process.GetProcessesByName(self.ProcessName))
                using (other)
                {
                    if (other.Id == self.Id || other.SessionId != self.SessionId) continue;
                    var window = other.MainWindowHandle;
                    if (window == IntPtr.Zero) continue;
                    if (IsIconic(window)) ShowWindowAsync(window, 9);
                    SetForegroundWindow(window);
                    break;
                }
                return;
            }
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Television());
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
        Activated += delegate { if (!status.Visible) view.Focus(); };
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
                if (IsTv(e.Source) && e.WebMessageAsJson == "\"close-tv\"") Close();
            };
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "if (window === top && location.origin === 'http://localhost:8080') " +
                "window.closeCineIsleTV = () => window.chrome.webview.postMessage('close-tv');");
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
