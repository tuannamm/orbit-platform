import { updateTask } from "@/app/actions";
import { decideTask, undoDecision } from "@/app/review-actions";
import { ReviewFlow } from "@/components/review-flow";
import { getPlanning, getReview } from "@/lib/review";
import { requireUser } from "@/lib/session";

export default async function ReviewPage() {
  const user = await requireUser();
  const now = new Date();
  const [review, planning] = await Promise.all([
    getReview(user.id, now),
    getPlanning(user.id, now),
  ]);

  return (
    <ReviewFlow
      userId={user.id}
      review={review}
      planning={planning}
      initialNowMs={now.getTime()}
      actions={{ decideTask, undoDecision, updateTask }}
    />
  );
}
