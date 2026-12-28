using System;
using System.ComponentModel.Composition.Hosting;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Xml.Linq;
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

        /// <summary>L'application Dynamics prend le SVG, XrmToolBox les PNG : rien d'autre ne relie les deux dessins.</summary>
        [Theory]
        [InlineData(Icons.Small)]
        [InlineData(Icons.Big)]
        public void Les_icones_reprennent_le_dessin_de_l_application_Dynamics(string base64)
        {
            using (var svg = typeof(PluginTests).Assembly.GetManifestResourceStream("icon.svg"))
            using (var image = new Bitmap(new MemoryStream(Convert.FromBase64String(base64))))
            {
                var root = XDocument.Load(svg).Root;
                var scale = image.Width / double.Parse(root.Attribute("viewBox").Value.Split(' ')[2], CultureInfo.InvariantCulture);
                double Read(XElement shape, string name) => double.Parse(shape.Attribute(name).Value, CultureInfo.InvariantCulture);
                Color PixelAt(double x, double y) => image.GetPixel((int)(x * scale), (int)(y * scale));

                var circles = root.Elements().Where(e => e.Name.LocalName == "circle").ToList();
                Assert.Equal(4, circles.Count);
                foreach (var circle in circles)
                {
                    double x = Read(circle, "cx"), y = Read(circle, "cy"), inside = Read(circle, "r") * 0.7;
                    var fill = ColorTranslator.FromHtml(circle.Attribute("fill").Value);
                    foreach (var (dx, dy) in new[] { (0.0, 0.0), (inside, 0.0), (-inside, 0.0), (0.0, inside), (0.0, -inside) })
                    {
                        Assert.Equal(fill.ToArgb(), PixelAt(x + dx, y + dy).ToArgb());
                    }
                }

                var lines = root.Descendants().Where(e => e.Name.LocalName == "line").ToList();
                Assert.Equal(4, lines.Count);
                foreach (var line in lines)
                {
                    var middle = PixelAt((Read(line, "x1") + Read(line, "x2")) / 2, (Read(line, "y1") + Read(line, "y2")) / 2);
                    var stroke = ColorTranslator.FromHtml(line.Attribute("stroke").Value);
                    // À 32 px, un trait est trop fin pour échapper au lissage des bords.
                    foreach (var gap in new[] { middle.A - stroke.A, middle.R - stroke.R, middle.G - stroke.G, middle.B - stroke.B })
                    {
                        Assert.InRange(gap, -20, 20);
                    }
                }
            }
        }

        /// <summary>NuGet veut un fichier, XrmToolBox du base64 : la même image est donc écrite deux fois.</summary>
        [Fact]
        public void Le_paquet_NuGet_a_la_grande_icone()
        {
            using (var png = typeof(PluginTests).Assembly.GetManifestResourceStream("icon.png"))
            using (var copy = new MemoryStream())
            {
                png.CopyTo(copy);
                Assert.Equal(Icons.Big, Convert.ToBase64String(copy.ToArray()));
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
