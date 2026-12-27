using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using McTools.Xrm.Connection;
using Microsoft.Crm.Sdk.Messages;
using Microsoft.Web.WebView2.Core;
using Microsoft.Xrm.Sdk;
using Newtonsoft.Json.Linq;
using XrmToolBox.Extensibility;

namespace UserRolePrivilegeMapper
{
    /// <summary>
    /// Relais entre l'interface web et XrmToolBox. Aucune règle de sécurité n'est calculée ici :
    /// tout est dans web/, partagé avec la ressource web de la solution.
    /// </summary>
    public sealed class AccessMapperControl : PluginControlBase
    {
        private const string RuntimeDownload = "https://developer.microsoft.com/microsoft-edge/webview2/";

        private const string JsonFilter = "Enquête (*.json)|*.json";

        private readonly WebViewHost web = new WebViewHost { Dock = DockStyle.Fill };

        private readonly SurveyFolder surveys =
            new SurveyFolder(Path.Combine(Paths.SettingsPath, "UserRolePrivilegeMapper", "Surveys"));

        /// <summary>La page lance des lectures en parallèle ; une connexion XrmToolBox n'en accepte qu'une à la fois.</summary>
        private readonly SemaphoreSlim serviceLock = new SemaphoreSlim(1);

        private bool unsaved;

        public AccessMapperControl()
        {
            web.MessageReceived += OnMessage;
            web.StartFailed += ShowStartFailure;
            Controls.Add(web);
        }

        public override void UpdateConnection(
            IOrganizationService newService, ConnectionDetail detail, string actionName, object parameter)
        {
            base.UpdateConnection(newService, detail, actionName, parameter);
            web.Post(new { kind = "event", name = "connectionChanged" });
        }

        public override void ClosingPlugin(PluginCloseInfo info)
        {
            if (!unsaved || info.Silent || info.FormReason == CloseReason.WindowsShutDown)
            {
                base.ClosingPlugin(info);
                return;
            }

            info.Cancel = MessageBox.Show(
                this, "L'enquête en cours n'est pas enregistrée. Fermer quand même ?", ToolName,
                MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes;
        }

        private async void OnMessage(JObject message)
        {
            var id = (int)message["id"];
            var method = (string)message["method"];
            try
            {
                var value = await Answer(id, method, (JObject)message["args"]);
                web.Post(new { id, kind = "result", value });
            }
            catch (Exception error)
            {
                LogError("{0} : {1}", method, error);
                web.Post(new { id, kind = "error", message = error.Message });
            }
        }

        /// <summary>Contrat : web/src/gateway/webViewGateway.ts.</summary>
        private async Task<object> Answer(int id, string method, JObject args)
        {
            switch (method)
            {
                case "getContext":
                    return await GetContext();
                case "connect":
                    RaiseRequestConnectionEvent(new RequestConnectionEventArgs { ActionName = "", Control = this });
                    return null;
                case "fetchAll":
                    var fetchXml = (string)args["fetchXml"];
                    return await Read(service =>
                    {
                        DataverseReader.FetchAll(service, fetchXml, rows => web.Post(new { id, kind = "rows", rows }));
                        return null;
                    });
                case "getEntities":
                    return await Read(DataverseReader.GetEntities);
                case "getLookups":
                    var entities = args["entities"].ToObject<string[]>();
                    return await Read(service => DataverseReader.GetLookups(service, entities));
                case "getRequiredComponents":
                    var components = args["components"].ToObject<List<ComponentRef>>();
                    return await Read(service => DataverseReader.GetRequiredComponents(
                        service, components, (done, total) => web.Post(new { id, kind = "progress", done, total })));
                case "surveys.list":
                    return surveys.List((file, error) => LogWarning("Enquête illisible, ignorée : {0} ({1})", file, error.Message));
                case "surveys.load":
                    return surveys.Load(SurveyId(args));
                case "surveys.save":
                    surveys.Save(SurveyId(args), (string)args["json"]);
                    return null;
                case "surveys.remove":
                    surveys.Remove(SurveyId(args));
                    return null;
                case "files.export":
                    return Export((string)args["fileName"], (string)args["text"], (string)args["base64"]);
                case "files.import":
                    return new { json = Import() };
                case "setUnsaved":
                    unsaved = (bool)args["unsaved"];
                    return null;
                default:
                    throw new NotSupportedException($"Appel inconnu : {method}");
            }
        }

        private static Guid SurveyId(JObject args) => Guid.Parse((string)args["id"]);

        private async Task<object> GetContext()
        {
            if (Service == null)
            {
                return new { connected = false, environment = "", url = "", version = "", userId = (Guid?)null };
            }

            var detail = ConnectionDetail;
            var userId = await Read(service => ((WhoAmIResponse)service.Execute(new WhoAmIRequest())).UserId);
            return new
            {
                connected = true,
                environment = detail.OrganizationFriendlyName ?? detail.ConnectionName,
                url = detail.WebApplicationUrl,
                version = detail.OrganizationVersion,
                userId,
            };
        }

        private async Task<object> Read(Func<IOrganizationService, object> work)
        {
            var service = Service ?? throw new InvalidOperationException("Aucune connexion Dataverse.");
            await serviceLock.WaitAsync();
            try
            {
                return await Task.Run(() => work(service));
            }
            finally
            {
                serviceLock.Release();
            }
        }

        /// <summary>Un fichier texte arrive dans <paramref name="text"/>, une image dans <paramref name="base64"/>.</summary>
        private bool Export(string fileName, string text, string base64)
        {
            var extension = Path.GetExtension(fileName);
            var filter = $"Fichier {extension} (*{extension})|*{extension}";
            using (var dialog = new SaveFileDialog { FileName = fileName, Filter = filter, DefaultExt = extension })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return false;
                if (base64 != null) File.WriteAllBytes(dialog.FileName, Convert.FromBase64String(base64));
                else File.WriteAllText(dialog.FileName, text);
                return true;
            }
        }

        private string Import()
        {
            using (var dialog = new OpenFileDialog { Filter = JsonFilter })
            {
                return dialog.ShowDialog(this) == DialogResult.OK ? File.ReadAllText(dialog.FileName) : null;
            }
        }

        private void ShowStartFailure(Exception error)
        {
            LogError("Démarrage de WebView2 : {0}", error);
            var missing = error is WebView2RuntimeNotFoundException;
            var notice = new LinkLabel
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleCenter,
                Text = missing
                    ? "Le runtime Microsoft Edge WebView2 manque sur ce poste.\nL'installer, puis rouvrir l'outil."
                    : $"L'interface n'a pas pu démarrer : {error.Message}",
                LinkArea = new LinkArea(0, 0),
            };
            if (missing)
            {
                notice.Links.Add(notice.Text.IndexOf("L'installer", StringComparison.Ordinal), "L'installer".Length, RuntimeDownload);
                notice.LinkClicked += (sender, e) => Process.Start((string)e.Link.LinkData);
            }

            Controls.Add(notice);
            notice.BringToFront();
        }
    }
}
