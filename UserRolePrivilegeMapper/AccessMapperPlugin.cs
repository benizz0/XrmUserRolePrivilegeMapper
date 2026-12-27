using System.ComponentModel.Composition;
using XrmToolBox.Extensibility;
using XrmToolBox.Extensibility.Interfaces;

namespace UserRolePrivilegeMapper
{
    [Export(typeof(IXrmToolBoxPlugin)),
        ExportMetadata("Name", "User Role Privilege Mapper"),
        ExportMetadata("Description", "Montre en graphe qui accède à quelles entités, et pourquoi : utilisateurs, équipes, rôles, privilèges, divisions et hiérarchie."),
        ExportMetadata("SmallImageBase64", Icons.Small),
        ExportMetadata("BigImageBase64", Icons.Big),
        ExportMetadata("BackgroundColor", "White"),
        ExportMetadata("PrimaryFontColor", "Black"),
        ExportMetadata("SecondaryFontColor", "Gray")]
    public class AccessMapperPlugin : PluginBase
    {
        public override IXrmToolBoxPluginControl GetControl() => new AccessMapperControl();
    }

    internal static class Icons
    {
        /// <summary>PNG 32 x 32.</summary>
        public const string Small =
            "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqG" +
            "QAAALXSURBVFhH7ZY/aBNRHMcPRHDoP1ysiVDBJYv0tRG0SXqvojmrKBa6BBwamkS6aHvn0qHtVY3UXAOXNmmbOBh1KajgUExSaHpjcCq4ZMwi" +
            "CEqJbVO0S5+82DR9v7uGWBOnfuDLQcgvn/f73cvjcdwxxxyV1KyFS4YnuVRE45bnprjEzBX4lfqRjLi5ZPgnl4oQJnRBdedP53p5KYmwC5bUlu" +
            "WIqpOy0WBJbUlFMgbScuh06kpqLq6TMgmvwZKa0rw0P6iXlnPyqZJrxnILrKsJivoCKaFYDr2b14lpTrwOkaarMml0jOeabTKC9VVhw063nRfW" +
            "7FggxfDCmgMLvQE11hcIRfM0yky0l0vMjhbHTeXJSJaeBY1O2d/UPUGKcYz/PH1tatDsWV0wedN5s3eV7D0X2wa0VugtYueFhX0xiNv3gARC0W" +
            "xwNmaBdQdpcIz1NTrG8y09fmJyJwgVw9CFmLwaOyHaJZTC3LzTf5spOoQGLFvOuN5uQDETT5rdrJW6L8XGO1WmqAImT/qXTgpy9r5WnqaNFzJQ" +
            "CGPjhaoOGfrDUGYU0+BK+dS088IiFOrCC3HGdAhtA9opKDMKsw9s+PqQTggngJ1uxlQBs0/7DIWsPP2VLpQpqvQa7vbfI8pMbEGOx9kiAy5Nf3" +
            "Nd9H/ZOefTdqG4vIAVfTMY32o1ehXdPb1vngTUl0ooRpRQLKOq8ZZNyWrZEtsnCxLSth91TG2IncX7gDW4rlqD66Rzej17YfiTj3YKOs8byg/S" +
            "hQVLF3a6urDQdxnfOF/6/LkaHaGL+Oh/+H1T7NgpSIgczKuxx7k9+Yd2Nb9/HJs9Wo/JuzJEn7qx/y1Lz4Z9PyTrLpSXMjcRfA9rakpBQiqUgl" +
            "T1Vz0yBQllDKT72RJRfe8D2yKKQymzAAnV9z6wJXa4oJSdQHv9L6YFCS1Ccal7IuN/2+XVsjmCRqmwKBdRlp4F/01+TC35Ddv3wDWRen9dAAAA" +
            "AElFTkSuQmCC";

        /// <summary>PNG 80 x 80.</summary>
        public const string Big =
            "iVBORw0KGgoAAAANSUhEUgAAAFAAAABQCAYAAACOEfKtAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqG" +
            "QAAAbySURBVHhe7ZtfaFtVHMdTQYjKXBVkWwpuDz7MB8lti1uX2NwyetM6fZggUobsXyKrQ2yTzTHZutQx1zWtS9pkS6JIXoQKKmVjNCk0yZtD" +
            "QarzYcKEgC956LKwJiOwh1353fTO5HdubnNvTrp57/3C52Uk9+T37Tnn9zu/c2cyGTJkyJAhQ4YMGTJkSENKzu40JUJ9j1kMM/gjhrAygXbT4p" +
            "UJUzKcNSXDPEkoZ0peiZtuhLfirxpKhgcrBmHTJCmYEuHD+BH6FMw6mFWkSeuTCCWM2ajWvP+4iR+pHwnLljBEOQuzp/GjtS9h6Ta858mTCJWF" +
            "rK0rJcMRwohmWAzP4yG0LVqzTwRmIcxqXQiKYmwAFWb346G0KQiUCJ4GoVE8lDaVCA2TwVMgERrHQ2lTC6EhInga6KacgeYADp4G8IfRhTJxc6" +
            "V2kzChGRKRHXgo7QrqNmxAE7Rdn72Dh9C2FsPMM4nQQ2yEWp47dpHf1DumkyxsMpmmgrEA991Vwgg1PHt5mn+x95zApt5zcybWZ8bjaUaBQLzd" +
            "H4zO+4Mx/uJMjLdcu0IYooS2n2b5TYPjjw2smDi2vJn1Pd37oZ3t77GzA33V4M9gTQQiOyaD0WUwT+Tk1Sj/yrXwI2xMI7RdC/HPH75QY95jE9" +
            "8aK2y2+2R/U4c709PhyvRVgz9DVYJpDmfc5nAW7KyTx9gczrLd4ZzbwzqJI9Wlmas9k8Foodo8YDIYy52KfLNrrZVPmFSPth9nfnlh4Nx9bBwG" +
            "74uCaR+l4xZ3qtDhTvMYiztV7nCn57YdXSJiUC2W3bfV7uDmsWFy2BzOjI3lhIsgfyBy2B+Mlknzosv+cFVHeWGmR2iQShhWRVZs58MyheWKTc" +
            "PAvrj1wI3tHe70PDZMDos7nbG4M81dZsGsszm4HDaoEWBGuj4eXcDGCcxE53zxuPRmD/UcHPfgaCYC51ypnh/rM4NB2LRqXnJO89uOLD7EBjUC" +
            "zEjL0SV1BXplbyONUcqnJ8/WzrxAjPqZFZYqNk4wb+AyYYoaFJu4mx3YoXbmYXr3vs2f+WKSh2V8KRhT9kMUCJIGJA/RvM17L/LbjiQJM9QgzE" +
            "Qly1npnrceg+++/9Af+LrxH6BS1fvilqEfCCOawpVaxuNJitbSxdhYbmPuclmf+eV94RRhAAUs7qX1Y4BSBAdPA5vDuWFXkFCK4OBpYHGl5GNg" +
            "WdYs1HMSBtAA9lY8Jm1tP5Qxr9VzhAE02HIsUz+GygmDDJwWe1iuZUlElFAsSwROC9mMDKcIHDRlWt4xgVMEDpouS/VjsLH9wxJBU4SjXgNiWd" +
            "xLw2TQFHGl6scAS4wMmiotv7eAJUYETRNXqn4MrSphRDailBE6KzhoisiWMizLtuOgaSI2GFqp7Ycy7Thomqx7IoFOCg6cCg4ui8dqlaCTggOn" +
            "Q2r9GFqVSGwObgKP1Sq1KpFY3OnGYrA7nMvYgGbo63+nfGhkZMNe/umeXtn56vGfqRbTFncqB0U6HktStJPJJ97PhQYqtPXxWLTVPb2yv3vqbu" +
            "GN8/8QJjSDbPKQEhS92Ag1HDx6vKaFD+19PBYtdU/lx7un87zI62f+IoxQg8WVDuCxGhLUbdgQJXzwoWuF6EY30Bdc9XbvLJ6w9omURqyymc8a" +
            "KLR3TeXnq80Tee2zW79jQxThSkfweIoEy1lpcxUuniAZQdtevMbETM5Eazbkwoi1/cGJzomSl8mWvAyPKXqY3AMPEy+dfLPmzXzY77qm8rexcU" +
            "CX/65w7ILaEPYwwhwZ4OIJklH1WKoFXRphNjq4LDar1jguZ3NwAagnq78PZmED12bjPJhc8nQOgkHYtDoUSl6rsB+J+x02Tvi3qZWaa0pIAHCK" +
            "gFIEm4WMy8GShXqy+vvUBMVwZWlz47X0y+5tsGzx7Vzw8iz/x5n38hImrcufp/bf4fx/k7NuOr9sDRRkkxUUw4KZrtR4De6MbAxPXJX74VhONP" +
            "C3sSHCGCX8evoAMu/eHOvLNlZq/F8lvqHw/cRZwhA1fOUL1+x3utCtL4e25E/sLmMz1HDPu+vRhfPfHsRjaFolLxPBRjSFh9HX/xNRkHEbouhh" +
            "ylAG4XE0KSiKsQE0WPVa6b0Q9DQLAsXB06DoseojiayOdg7j4GlQ9Fjr31VoSUVP5xAOngaro0z9uwotSWgOSBjQLPCHwWNpUryPNUPWxAY0S3" +
            "nEKnt805SgbsMGNEPRyzT25pRWBKUMzVmom+VbLcia2AiVzOFn60LCXuhlliUMaRjhRIMarLoStO5LHuY2NqZBCtCIxc/UnWAmrrXysUF1KXqZ" +
            "hK5nnpTue7p6Sl7mJjYLkRXb+YbqCOo5OO5BkqliFJY7/qwhQ4YMGTJkyJAhQ09C/wIvXX8enqvLDQAAAABJRU5ErkJggg==";
    }
}
