import com.onthegomap.planetiler.Planetiler;
import com.onthegomap.planetiler.config.Arguments;
import com.protomaps.basemap.Basemap;
import com.protomaps.basemap.feature.CountryCoder;
import com.protomaps.basemap.feature.QrankDb;
import com.protomaps.basemap.postprocess.Clip;
import java.nio.file.Path;

/** Inland regional profile: OSM contains the Nile, streets, buildings and labels.
 * Avoid downloading global coastline/landcover datasets for this inland area. */
public class GenerateCairo {
  public static void main(String[] argv) throws Exception {
    var args = Arguments.fromArgsOrConfigFile(argv);
    var planetiler = Planetiler.create(args);
    var clip = Clip.fromGeoJSONFile(args.getStats(), 0, 15, true, 0,
      Path.of(args.getString("clip", "Coverage polygon", "coverage.geojson")));
    var profile = new Basemap(QrankDb.fromCsv(Path.of("qrank.csv.gz")),
      CountryCoder.fromJarResource(), clip, "");
    planetiler.addOsmSource("osm", Path.of("egypt.osm.pbf"), null)
      .setProfile(profile).setOutput(Path.of("cairo.pmtiles")).run();
  }
}
