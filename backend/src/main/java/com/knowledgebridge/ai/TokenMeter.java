package com.knowledgebridge.ai;

/**
 * Adds up what the providers reported for every model call made while one request is being answered (the answer itself, a
 * second try, a re-wording, a re-ranking), so the person can see what that answer cost in tokens.
 *
 * <p>Nothing here is estimated: only numbers the provider returned in its own {@code usage} object are added. A call whose
 * reply carried no usage is counted as a call without a figure, and the tally then says so instead of showing a made-up
 * number. The tally lives on the request thread (model calls are made synchronously on it) and must be {@link #end()}ed.
 */
public final class TokenMeter {
  /** {@code total} is the provider's own total when it gave one (it can exceed input plus output when hidden reasoning is billed). */
  public record Tally(long input, long output, long total, int calls, int unreported) {
    /** True when at least one call reported numbers and none was left without them. */
    public boolean reported() { return calls > 0 && unreported == 0; }
  }

  private static final class Counter { long input; long output; long total; int calls; int unreported; }
  private static final ThreadLocal<Counter> CURRENT = new ThreadLocal<>();

  private TokenMeter() {}

  /** Starts a fresh tally for the request on this thread. */
  public static void begin() { CURRENT.set(new Counter()); }

  /** Counts one finished model call, if a tally is running on this thread. */
  public static void add(LlmClient.Completion completion) {
    Counter counter = CURRENT.get();
    if (counter == null || completion == null) return;
    counter.calls++;
    long input = completion.promptTokens();
    long output = completion.completionTokens();
    long total = Math.max(completion.totalTokens(), input + output);
    if (total <= 0) { counter.unreported++; return; } // the provider sent no usage: say so, never guess
    counter.input += input;
    counter.output += output;
    counter.total += total;
  }

  /** The tally so far, or an empty one when none is running (for example a saved answer that called no model). */
  public static Tally peek() {
    Counter counter = CURRENT.get();
    return counter == null ? new Tally(0, 0, 0, 0, 0) : new Tally(counter.input, counter.output, counter.total, counter.calls, counter.unreported);
  }

  /** Ends the tally and returns it. */
  public static Tally end() {
    Tally tally = peek();
    CURRENT.remove();
    return tally;
  }
}
