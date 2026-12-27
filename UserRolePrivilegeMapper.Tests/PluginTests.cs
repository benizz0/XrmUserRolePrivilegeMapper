using System;
using System.ComponentModel.Composition.Hosting;
using System.Drawing;
using System.IO;
using System.Linq;
using XrmToolBox.Extensibility.Interfaces;
using Xunit;

namespace UserRolePrivilegeMapper.Tests
{
    /// <summary>Ce que XrmToolBox lit de la DLL avant même d'ouvrir l'outil.</summary>
    public class PluginTests
    {
        [Fact]
        public void XrmToolBox_trouve_un_seul_plugin_avec_ses_metadonnees()
        {
            using (var catalog = new AssemblyCatalog(typeof(AccessMapperPlugin).Assembly))
            {
                var export = catalog.Parts.SelectMany(p => p.ExportDefinitions).Single();

                Assert.Equal(typeof(IXrmToolBoxPlugin).FullName, export.ContractName);
                Assert.Equal("User Role Privilege Mapper", export.Metadata["Name"]);
                foreach (var name in new[] { "Description", "BackgroundColor", "PrimaryFontColor", "SecondaryFontColor" })
                {
                    Assert.False(string.IsNullOrEmpty((string)export.Metadata[name]), name);
                }
            }
        }

        [Theory]
        [InlineData(Icons.Small, 32)]
        [InlineData(Icons.Big, 80)]
        public void Les_icones_ont_la_taille_attendue(string base64, int size)
        {
            using (var image = Image.FromStream(new MemoryStream(Convert.FromBase64String(base64))))
            {
                Assert.Equal(new Size(size, size), image.Size);
            }
        }

        [Fact]
        public void L_interface_est_embarquee_et_sans_ressource_externe()
        {
            var assembly = typeof(AccessMapperPlugin).Assembly;
            using (var reader = new StreamReader(assembly.GetManifestResourceStream("UserRolePrivilegeMapper.index.html")))
            {
                var html = reader.ReadToEnd();
                Assert.Contains("id=\"app\"", html);
                Assert.DoesNotContain("<script src", html);
                Assert.DoesNotContain("rel=\"stylesheet\" href", html);
            }
        }

        [Fact]
        public void Json_garde_les_dates_en_texte()
        {
            Assert.Equal("2026-01-02T03:04:05Z", (string)Json.Parse("{\"d\":\"2026-01-02T03:04:05Z\"}")["d"]);
        }
    }
}
