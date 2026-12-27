using System;
using System.Globalization;
using System.IO;
using Xunit;

namespace UserRolePrivilegeMapper.Tests
{
    public sealed class LanguageSettingTests : IDisposable
    {
        private readonly string path = Path.Combine(Path.GetTempPath(), "urpm-tests-" + Guid.NewGuid().ToString("N"));

        private readonly CultureInfo before = CultureInfo.CurrentUICulture;

        private string FilePath => Path.Combine(path, "language.txt");

        private LanguageSetting Setting => new LanguageSetting(FilePath);

        public void Dispose()
        {
            CultureInfo.CurrentUICulture = before;
            if (Directory.Exists(path)) Directory.Delete(path, true);
        }

        [Theory]
        [InlineData("fr-FR", 1036)]
        [InlineData("en-US", 1033)]
        [InlineData("de-DE", 1031)]
        public void Sans_choix_c_est_la_langue_de_l_application(string culture, int lcid)
        {
            CultureInfo.CurrentUICulture = new CultureInfo(culture);
            Assert.Equal(lcid, Setting.Get());
            Assert.False(Directory.Exists(path));
        }

        [Fact]
        public void Le_choix_est_garde_et_l_emporte()
        {
            CultureInfo.CurrentUICulture = new CultureInfo("fr-FR");
            Setting.Save(1036);
            Setting.Save(1033);
            Assert.Equal(1033, Setting.Get());
        }

        [Fact]
        public void Un_fichier_abime_ou_verrouille_n_empeche_pas_l_ouverture()
        {
            CultureInfo.CurrentUICulture = new CultureInfo("fr-FR");
            Directory.CreateDirectory(path);
            File.WriteAllText(FilePath, "anglais");
            Assert.Equal(1036, Setting.Get());
            using (File.Open(FilePath, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
            {
                Assert.Equal(1036, Setting.Get());
            }
        }

        [Theory]
        [InlineData("fr-CA", true)]
        [InlineData("fr-DZ", true)]
        [InlineData("fr", true)]
        [InlineData("en-GB", false)]
        [InlineData("de-DE", false)]
        public void Une_region_garde_sa_langue(string culture, bool french)
        {
            Assert.Equal(french, LanguageSetting.IsFrench(LanguageSetting.LcidOf(new CultureInfo(culture))));
        }
    }
}
