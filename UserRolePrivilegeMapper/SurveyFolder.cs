using System;
using System.Collections.Generic;
using System.IO;
using Newtonsoft.Json;

namespace UserRolePrivilegeMapper
{
    /// <summary>
    /// Une enquête = un fichier JSON, au même format que l'export. Le dossier peut donc être copié,
    /// sauvegardé ou partagé tel quel.
    /// </summary>
    internal sealed class SurveyFolder
    {
        private readonly string path;

        public SurveyFolder(string path)
        {
            this.path = path;
        }

        /// <param name="onUnreadable">Reçoit les fichiers illisibles : ils ne doivent pas cacher les autres.</param>
        public List<object> List(Action<string, Exception> onUnreadable)
        {
            var summaries = new List<object>();
            if (!Directory.Exists(path)) return summaries;
            foreach (var file in Directory.EnumerateFiles(path, "*.json"))
            {
                try
                {
                    var survey = Json.Parse(File.ReadAllText(file));
                    summaries.Add(new
                    {
                        // Le nom du fichier fait foi : c'est lui que Load et Remove utilisent.
                        id = Guid.Parse(Path.GetFileNameWithoutExtension(file)),
                        name = (string)survey["name"] ?? "",
                        environment = (string)survey["origin"]?["environment"] ?? "",
                        url = (string)survey["origin"]?["url"] ?? "",
                        organizationId = (string)survey["origin"]?["organizationId"] ?? "",
                        modifiedOn = (string)survey["modifiedOn"] ?? "",
                    });
                }
                catch (Exception error) when (error is JsonException || error is IOException || error is FormatException)
                {
                    onUnreadable(file, error);
                }
            }

            return summaries;
        }

        public string Load(Guid id) => File.ReadAllText(FileOf(id));

        /// <summary>Écrit à côté puis remplace : une coupure en cours d'écriture n'abîme pas l'enquête existante.</summary>
        public void Save(Guid id, string json)
        {
            Directory.CreateDirectory(path);
            var file = FileOf(id);
            var draft = file + ".tmp";
            File.WriteAllText(draft, json);
            if (File.Exists(file)) File.Replace(draft, file, null);
            else File.Move(draft, file);
        }

        public void Remove(Guid id) => File.Delete(FileOf(id));

        private string FileOf(Guid id) => Path.Combine(path, id.ToString("D") + ".json");
    }
}
