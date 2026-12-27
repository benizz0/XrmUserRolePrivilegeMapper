using System;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace UserRolePrivilegeMapper
{
    /// <summary>
    /// Affiche l'interface web embarquée dans la DLL et échange avec elle des messages JSON.
    /// La page est la même que la ressource web de la solution ; seul l'hôte virtuel lui dit qu'elle est dans XrmToolBox.
    /// </summary>
    internal sealed class WebViewHost : UserControl
    {
        /// <summary>Doit rester égal à XRMTOOLBOX_HOST dans web/src/gateway/detectHost.ts.</summary>
        private const string Origin = "https://urpm.xrmtoolbox.local/";

        private const string PageResource = "UserRolePrivilegeMapper.index.html";

        /// <summary>La page ne peut contacter aucun serveur : Dataverse passe uniquement par les messages.</summary>
        private const string PageHeaders =
            "Content-Type: text/html; charset=utf-8\r\n" +
            "Cache-Control: no-store\r\n" +
            "Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:";

        private readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };

        public WebViewHost()
        {
            Controls.Add(view);
        }

        public event Action<JObject> MessageReceived;

        public event Action<Exception> StartFailed;

        /// <summary>Appelable depuis n'importe quel thread ; les messages arrivent dans l'ordre des appels.</summary>
        public void Post(object message)
        {
            var json = JsonConvert.SerializeObject(message);
            try
            {
                BeginInvoke((Action)(() => view.CoreWebView2?.PostWebMessageAsJson(json)));
            }
            catch (InvalidOperationException)
            {
                // Outil fermé pendant un appel : plus personne n'attend la réponse.
            }
        }

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            try
            {
                // Par défaut WebView2 écrit à côté de l'exe, souvent en lecture seule. Rien d'utile n'y est conservé.
                var dataFolder = Path.Combine(Path.GetTempPath(), "UserRolePrivilegeMapper", "WebView2");
                var environment = await CoreWebView2Environment.CreateAsync(null, dataFolder);
                await view.EnsureCoreWebView2Async(environment);
                if (IsDisposed) return;
                Configure(view.CoreWebView2);
                view.CoreWebView2.Navigate(Origin);
            }
            catch (ObjectDisposedException)
            {
                // Outil fermé pendant le démarrage.
            }
            catch (Exception error)
            {
                StartFailed?.Invoke(error);
            }
        }

        private void Configure(CoreWebView2 core)
        {
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            // F5 rechargerait la page et perdrait l'enquête en cours.
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
#if !DEBUG
            core.Settings.AreDevToolsEnabled = false;
#endif
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (sender, e) => e.Response = Respond(core.Environment, e.Request.Uri);
            core.NavigationStarting += (sender, e) => e.Cancel = !IsOwnPage(e.Uri);
            core.NewWindowRequested += (sender, e) => e.Handled = true;
            core.WebMessageReceived += (sender, e) =>
            {
                if (IsOwnPage(e.Source)) MessageReceived?.Invoke(Json.Parse(e.WebMessageAsJson));
            };
        }

        private static CoreWebView2WebResourceResponse Respond(CoreWebView2Environment environment, string uri)
        {
            return uri == Origin
                ? environment.CreateWebResourceResponse(
                    Assembly.GetExecutingAssembly().GetManifestResourceStream(PageResource), 200, "OK", PageHeaders)
                : environment.CreateWebResourceResponse(null, 404, "Not Found", "");
        }

        private static bool IsOwnPage(string uri) => uri.StartsWith(Origin, StringComparison.OrdinalIgnoreCase);
    }

    internal static class Json
    {
        /// <summary>Newtonsoft transforme sinon en DateTime tout texte qui ressemble à une date.</summary>
        public static JObject Parse(string json)
        {
            using (var reader = new JsonTextReader(new StringReader(json)) { DateParseHandling = DateParseHandling.None })
            {
                return JObject.Load(reader);
            }
        }
    }
}
