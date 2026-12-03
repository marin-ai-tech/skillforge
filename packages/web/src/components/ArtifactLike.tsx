import { useState } from "react";
import { Link, useLocation } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "./Button.tsx";
import { STR } from "../lib/strings.ts";
import { putLike, deleteLike } from "../api/client.ts";
import type { ArtifactDetailResponse, ArtifactSummary } from "../api/types.ts";

function isOwnerOf(artifact: ArtifactSummary, username: string | undefined): boolean {
  return !!username && !!artifact.owner && username.toLowerCase() === artifact.owner.toLowerCase();
}

function loginNext(pathname: string, search: string): string {
  return "/login?next=" + encodeURIComponent(pathname + search);
}

function patchCardLikes(
  prev: ArtifactDetailResponse | undefined,
  likes_count: number,
  liked_by_me: boolean,
): ArtifactDetailResponse | undefined {
  return prev ? { ...prev, likes_count, liked_by_me } : prev;
}

function LikeGlyph({ filled }: { filled?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" className="shrink-0">
      {filled ? (
        <path
          fill="currentColor"
          d="M8 14s-5.5-3.4-7-6.3C-.2 5.7.6 3 3 3c1.5 0 2.6.9 3 1.6C6.4 3.9 7.5 3 9 3c2.4 0 3.2 2.7 2 4.7C13.5 10.6 8 14 8 14z"
        />
      ) : (
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          d="M8 13.2s-5-3.1-6.3-5.7C.5 5.4 1.2 3.2 3.3 3.2c1.3 0 2.3.8 2.7 1.5.4-.7 1.4-1.5 2.7-1.5 2.1 0 2.8 2.2 1.6 4.3C13 10.1 8 13.2 8 13.2z"
        />
      )}
    </svg>
  );
}

function LikeAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs text-danger">
      {message}
    </p>
  );
}

function LikeCount({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center text-xs text-ink">
      <span className="sr-only">{STR.browse.likesLabel(count)}</span>
      <span aria-hidden="true">{count}</span>
    </span>
  );
}

const UNPRESSED =
  "inline-flex items-center gap-1 rounded-sf border border-line bg-surface px-2 py-1 text-xs text-ink hover:bg-surface-2";
const PRESSED =
  "inline-flex items-center gap-1 rounded-sf border border-accent bg-accent px-2 py-1 text-xs text-on-accent hover:bg-accent";

function LikeButton({
  liked,
  count,
  pending,
  onToggle,
}: {
  liked: boolean;
  count: number;
  pending: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      data-testid="artifact-like"
      aria-pressed={liked}
      pending={pending}
      className={liked ? PRESSED : UNPRESSED}
      onClick={onToggle}
    >
      <LikeGlyph filled={liked} />
      {STR.art.page.like}
      <span className="sr-only" aria-hidden="true">
        {count}
      </span>
    </Button>
  );
}

export function ArtifactLike({
  card,
  username,
  meReady,
}: {
  card: ArtifactDetailResponse;
  username: string | undefined;
  meReady: boolean;
}) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const artifact = card.artifact;
  const liked = !!card.liked_by_me;
  const count = card.likes_count ?? 0;
  const type = artifact.type;
  const name = artifact.name;
  const queryKey = ["artifact", type, name] as const;

  const mut = useMutation({
    mutationFn: (next: boolean) => (next ? putLike(type, name) : deleteLike(type, name)),
    onMutate: async (next) => {
      setError(null);
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<ArtifactDetailResponse>(queryKey);
      const prevCount = prev?.likes_count ?? card.likes_count ?? 0;
      const prevLiked = prev?.liked_by_me ?? !!card.liked_by_me;
      const likes_count = next
        ? prevLiked
          ? prevCount
          : prevCount + 1
        : prevLiked
          ? Math.max(0, prevCount - 1)
          : prevCount;
      queryClient.setQueryData<ArtifactDetailResponse>(queryKey, (curr) =>
        patchCardLikes(curr, likes_count, next),
      );
      return { prev };
    },
    onSuccess: (data) => {
      setError(null);
      queryClient.setQueryData<ArtifactDetailResponse>(queryKey, (curr) =>
        patchCardLikes(curr, data.likes_count, data.liked_by_me),
      );
    },
    onError: (_err, _next, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(queryKey, ctx.prev);
      setError(STR.art.page.likeFailed);
    },
  });

  const owner = isOwnerOf(artifact, username);
  const showButton = meReady && !!username && !owner;
  const showSignIn = meReady && !username;

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {showButton ? (
        <LikeButton
          liked={liked}
          count={count}
          pending={mut.isPending}
          onToggle={() => mut.mutate(!liked)}
        />
      ) : null}
      <LikeCount count={count} />
      {showSignIn ? (
        <Link
          to={loginNext(location.pathname, location.search)}
          className="text-xs text-accent no-underline hover:underline"
        >
          {STR.art.page.signInToLike}
        </Link>
      ) : null}
      <LikeAlert message={error} />
    </span>
  );
}
