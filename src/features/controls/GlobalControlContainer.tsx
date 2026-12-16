import { Box, Divider } from "@mui/material";
import { useDataStore } from "../../store/store";
import { useNormalizedQuery } from "../../store/serverQuery";
import GlobalThresholds from "./GlobalThresholds";
import GnomadPopChoice from "./GnomadPopChoice";
import ResourceFilter from "./ResourceFilter";
import CisTransToggles from "./CisTransToggles";

const GlobalControlContainer = () => {
  const variantInput: string = useDataStore((state) => state.variantInput)!;
  // gate on the normalized BFF query — the single /v1/results cache key the tables read from
  const { isError, isFetching, isLoading } = useNormalizedQuery(variantInput);
  const isNotReadyYet = isError || isFetching || isLoading;

  return (
    <Box
      sx={{
        display: "flex",
        gap: "1rem",
        p: "0.5rem",
        flexWrap: "wrap",
        flexDirection: "row",
      }}>
      <Box
        sx={{
          display: "flex",
          flexDirection: "row",
          // the filters stay on one row: without these they widen the page at 1280px
          maxWidth: "100%",
          "& .MuiFormControlLabel-label": { fontSize: "0.875rem" },
        }}>
        {/* TODO - add back in and implement when we have more finemapping data
          <GlobalAssocFinemapSwitches isNotReadyYet={isNotReadyYet} />
          <Divider sx={{ margin: "auto" }} orientation="vertical" /> */}
        {/* data-type/QTL filtering lives in ResourceFilter */}
        <GlobalThresholds isNotReadyYet={isNotReadyYet} />
        <Divider sx={{ margin: "auto" }} orientation="vertical" />
        {/* QTL cis/trans toggles re-added from the pre-refactor controls; cis-window field lives here too. */}
        <CisTransToggles isNotReadyYet={isNotReadyYet} />
        <Divider sx={{ margin: "auto" }} orientation="vertical" />
        {/* lifted resource filter (refactor.md §4); dynamic from the data, reactive via the store. */}
        <ResourceFilter isNotReadyYet={isNotReadyYet} />
        <Divider sx={{ margin: "auto" }} orientation="vertical" />
        <GnomadPopChoice isNotReadyYet={isNotReadyYet} />
      </Box>
    </Box>
  );
};

export default GlobalControlContainer;
