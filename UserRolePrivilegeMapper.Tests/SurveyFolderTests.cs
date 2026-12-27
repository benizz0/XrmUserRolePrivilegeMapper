using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Newtonsoft.Json.Linq;
using Xunit;

namespace UserRolePrivilegeMapper.Tests
{
    public sealed class SurveyFolderTests : IDisposable
    {
        private static readonly Guid Id = new Guid("0a0a0a0a-0000-4000-8000-000000000001");

        private readonly string path = Path.Combine(Path.GetTempPath(), "urpm-tests-" + Guid.NewGuid().ToString("N"));

        private readonly List<string> unreadable = new List<string>();

        private SurveyFolder Folder => new SurveyFolder(path);

        public void Dispose()
        {
            if (Directory.Exists(path)) Directory.Delete(path, true);
        }

        [Fact]
        public void Sans_dossier_la_liste_est_vide()
        {
            Assert.Empty(List());
            Assert.False(Directory.Exists(path));
        }

        [Fact]
        public void Enregistrer_puis_relire_rend_le_meme_texte()
        {
            const string json = "{\"name\":\"Été €\",\"modifiedOn\":\"2026-01-02T03:04:05.000Z\",\"origin\":{\"environment\":\"Démo\","
                + "\"url\":\"https://demo.example\",\"organizationId\":\"0b0b0b0b-0000-4000-8000-000000000001\"}}";

            Folder.Save(Id, json);

            Assert.Equal(json, Folder.Load(Id));
            var summary = List().Single();
            Assert.Equal(Id, (Guid)summary["id"]);
            Assert.Equal("Été €", (string)summary["name"]);
            Assert.Equal("Démo", (string)summary["environment"]);
            Assert.Equal("https://demo.example", (string)summary["url"]);
            Assert.Equal("0b0b0b0b-0000-4000-8000-000000000001", (string)summary["organizationId"]);
            // Le tri de l'interface compare ce texte : il ne doit pas devenir une date.
            Assert.Equal("2026-01-02T03:04:05.000Z", (string)summary["modifiedOn"]);
        }

        [Fact]
        public void Enregistrer_a_nouveau_remplace_sans_laisser_de_brouillon()
        {
            Folder.Save(Id, "{\"name\":\"Une enquête au nom plus long\"}");
            Folder.Save(Id, "{\"name\":\"B\"}");

            Assert.Equal("{\"name\":\"B\"}", Folder.Load(Id));
            Assert.Equal(Id + ".json", Path.GetFileName(Directory.GetFiles(path).Single()));
        }

        [Fact]
        public void Un_fichier_illisible_ne_cache_pas_les_autres()
        {
            Folder.Save(Id, "{\"name\":\"Bonne\"}");
            File.WriteAllText(Path.Combine(path, "0a0a0a0a-0000-4000-8000-000000000002.json"), "{ pas du json");
            File.WriteAllText(Path.Combine(path, "pas-un-guid.json"), "{\"name\":\"Copie\"}");

            Assert.Equal("Bonne", (string)List().Single()["name"]);
            Assert.Equal(2, unreadable.Count);
        }

        [Fact]
        public void Supprimer_deux_fois_ne_pose_pas_de_probleme()
        {
            Folder.Save(Id, "{}");
            Folder.Remove(Id);
            Folder.Remove(Id);

            Assert.Empty(List());
        }

        private JArray List() => JArray.FromObject(Folder.List((file, error) => unreadable.Add(file)));
    }
}
