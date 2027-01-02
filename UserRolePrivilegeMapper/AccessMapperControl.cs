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
    /// tout est dans web/, partagé avec la ressource web de la solution. Les textes aussi : la page envoie ceux des boîtes
    /// de dialogue.
    /// </summary>
    public sealed class AccessMapperControl : PluginControlBase
    {
        private const string RuntimeDownload = "https://developer.microsoft.com/microsoft-edge/webview2/";

        private readonly WebViewHost web = new WebViewHost { Dock = DockStyle.Fill };

        private readonly SurveyFolder surveys =
            new SurveyFolder(Path.Combine(Paths.SettingsPath, "UserRolePrivilegeMapper", "Surveys"));

        private readonly LanguageSetting language =
            new LanguageSetting(Path.Combine(Paths.SettingsPath, "UserRolePrivilegeMapper", "language.txt"));

        /// <summary>La page lance des lectures en parallèle ; une connexion XrmToolBox n'en accepte qu'une à la fois.</summary>
        private readonly SemaphoreSlim serviceLock = new SemaphoreSlim(1);

        /// <summary>Question à poser avant de fermer ; null quand il n'y a rien à perdre.</summary>
        private string closeQuestion;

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
            if (closeQuestion == null || info.Silent || info.FormReason == CloseReason.WindowsShutDown)
            {
                base.ClosingPlugin(info);
                return;
            }

            info.Cancel = MessageBox.Show(
                this, closeQuestion, ToolName,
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
                var code = error is NotConnectedException ? "notConnected" : null;
                web.Post(new { id, kind = "error", code, message = error.Message });
            }
        }

        /// <summary>Contrat : web/src/gateway/webViewGateway.ts.</summary>
        private async Task<object> Answer(int id, string method, JObject args)
        {
            switch (method)
            {
                case "getContext":
                    return await GetContext();
                case "fetchAll":
                    var fetchXml = (string)args["fetchXml"];
                    return await Read(service =>
                    {
                        DataverseReader.FetchAll(service, fetchXml, rows => web.Post(new { id, kind = "rows", rows }));
                        return null;
                    });
                case "getEntities":
                    return await Read(DataverseReader.GetEntities);
                case "getLanguages":
                    return await Read(DataverseReader.GetLanguages);
                case "getLookups":
                    var entities = args["entities"].ToObject<string[]>();
                    return await Read(service => DataverseReader.GetLookups(service, entities));
                case "getRelationships":
                    var tables = args["entities"].ToObject<string[]>();
                    return await Read(service =>
                    {
                        DataverseReader.GetRelationships(service, tables, rows => web.Post(new { id, kind = "rows", rows }));
                        return null;
                    });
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
                    return Export((string)args["fileName"], (string)args["fileType"], (string)args["text"], (string)args["base64"]);
                case "files.import":
                    return new { json = Import((string)args["fileType"]) };
                case "language.get":
                    return language.Get();
                case "language.save":
                    language.Save((int)args["lcid"]);
                    return null;
                case "setUnsaved":
                    closeQuestion = (string)args["question"];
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
            var service = Service ?? throw new NotConnectedException();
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

        /// <summary>Un fichier texte arrive dans <paramref name="text"/>, un fichier binaire dans <paramref name="base64"/>.</summary>
        private bool Export(string fileName, string fileType, string text, string base64)
        {
            var extension = Path.GetExtension(fileName);
            var filter = $"{fileType} (*{extension})|*{extension}";
            using (var dialog = new SaveFileDialog { FileName = fileName, Filter = filter, DefaultExt = extension })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK) return false;
                if (base64 != null) File.WriteAllBytes(dialog.FileName, Convert.FromBase64String(base64));
                else File.WriteAllText(dialog.FileName, text);
                return true;
            }
        }

        private string Import(string fileType)
        {
            using (var dialog = new OpenFileDialog { Filter = $"{fileType} (*.json)|*.json" })
            {
                return dialog.ShowDialog(this) == DialogResult.OK ? File.ReadAllText(dialog.FileName) : null;
            }
        }

        /// <summary>Seul texte que la page ne peut pas fournir : elle n'a pas démarré. Français ou anglais seulement.</summary>
        private void ShowStartFailure(Exception error)
        {
            LogError("Démarrage de WebView2 : {0}", error);
            var missing = error is WebView2RuntimeNotFoundException;
            var french = LanguageSetting.IsFrench(language.Get());
            var install = french ? "L'installer" : "Install it";
            var missingText = french
                ? $"Le runtime Microsoft Edge WebView2 manque sur ce poste.\n{install}, puis rouvrir l'outil."
                : $"The Microsoft Edge WebView2 runtime is missing on this computer.\n{install}, then open the tool again.";
            var failedText = french ? "L'interface n'a pas pu démarrer :" : "The interface could not start:";
            var notice = new LinkLabel
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleCenter,
                Text = missing ? missingText : $"{failedText} {error.Message}",
                LinkArea = new LinkArea(0, 0),
            };
            if (missing)
            {
                notice.Links.Add(notice.Text.IndexOf(install, StringComparison.Ordinal), install.Length, RuntimeDownload);
                notice.LinkClicked += (sender, e) => Process.Start((string)e.Link.LinkData);
            }

            Controls.Add(notice);
            notice.BringToFront();
        }

        /// <summary>La page a son propre texte pour cette erreur : elle n'en reçoit que le code.</summary>
        private sealed class NotConnectedException : InvalidOperationException
        {
            public NotConnectedException()
                : base("Aucune connexion Dataverse.")
            {
            }
        }
    }
}
