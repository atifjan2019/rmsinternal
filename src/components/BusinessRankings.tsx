import React from "react";
import { Notice, Spinner } from "./ui";
import BusinessHeader from "./BusinessHeader";
import RankHeatmap from "./RankHeatmap";
import { useBusiness } from "./useBusiness";

/** A business's rankings page: the heatmap of where it ranks on Google for a keyword. */
export default function BusinessRankings({ locationId }: { locationId: string }) {
    const { location, loading, error } = useBusiness(locationId);
    if (loading) return <Spinner />;
    if (!location) {
        return (
            <Notice tone="bad">
                {error || "Business not found."} <a href="/rankings" className="font-bold underline">Back to Rank Heatmap</a>
            </Notice>
        );
    }
    return (
        <div className="space-y-6">
            <BusinessHeader location={location} locationId={locationId} current="rankings" />
            <RankHeatmap location={location} />
        </div>
    );
}
