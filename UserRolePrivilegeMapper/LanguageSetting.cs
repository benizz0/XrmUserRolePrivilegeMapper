using System;
using System.Globalization;
using System.IO;

namespace UserRolePrivilegeMapper
{
    /// <summary>
    /// Langue de l'interface, en LCID comme dans Dynamics. Le choix est un nombre seul dans un fichier.
    /// Les textes et le repli sur l'anglais sont dans web/src/labels.
    /// </summary>
    internal sealed class LanguageSetting
    {
        private const int CustomLocale = 0x1000;

        private const int PrimaryLanguageMask = 0x3ff;

        private const int French = 0x0c;

        private readonly string file;

        public LanguageSetting(string file)
        {
            this.file = file;
        }

        /// <summary>Le choix de la personne ; sans choix lisible, la langue de l'application, donc de Windows par défaut.</summary>
        public int Get()
        {
            try
            {
                if (File.Exists(file) && int.TryParse(File.ReadAllText(file), out var chosen)) return chosen;
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                // Un choix illisible ne doit pas empêcher d'ouvrir l'outil.
            }

            return LcidOf(CultureInfo.CurrentUICulture);
        }

        public void Save(int lcid)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, lcid.ToString(CultureInfo.InvariantCulture));
        }

        /// <summary>Windows donne le même LCID à toutes les régions qu'il ne connaît pas : leur langue est chez leur parent.</summary>
        public static int LcidOf(CultureInfo culture)
        {
            while (culture.LCID == CustomLocale && !culture.Parent.Equals(CultureInfo.InvariantCulture)) culture = culture.Parent;
            return culture.LCID;
        }

        public static bool IsFrench(int lcid) => (lcid & PrimaryLanguageMask) == French;
    }
}
