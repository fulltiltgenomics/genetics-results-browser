import { Box, Link, Tooltip } from "@mui/material";
import broadLogo from "../../assets/broad-logo.png";
import finngenLogo from "../../assets/finngen-logo-400-1.png";
import { FullTiltGenomicsMark } from "../../assets/FullTiltGenomicsMark";

export const FULL_TILT_GENOMICS_URL = "https://fulltiltgenomics.fi";

/** the "/" link on its own, for layouts with no room for the other logos */
export const FullTiltGenomicsLink = ({ size = 24 }: { size?: number }) => (
  <Tooltip title="Full Tilt Genomics">
    <Link
      href={FULL_TILT_GENOMICS_URL}
      target="_blank"
      rel="noopener"
      aria-label="Full Tilt Genomics"
      color="inherit"
      sx={{ display: "inline-flex", borderRadius: 0.5, fontSize: size }}>
      <FullTiltGenomicsMark />
    </Link>
  </Tooltip>
);

/** the logos of the organisations behind the deployment, sized to sit in a footer or a rail */
export const PartnerLogos = ({
  height = 20,
  direction = "row",
}: {
  height?: number;
  direction?: "row" | "column";
}) => {
  // both raster logos are drawn for a white background
  const plate = { height, backgroundColor: "white", p: 0.25, borderRadius: 0.5 };
  return (
    <Box sx={{ display: "flex", flexDirection: direction, alignItems: "center", gap: 1 }}>
      <Box component="img" src={broadLogo} alt="Broad Institute" sx={plate} />
      <Box component="img" src={finngenLogo} alt="FinnGen" sx={plate} />
      <FullTiltGenomicsLink size={height + 4} />
    </Box>
  );
};
