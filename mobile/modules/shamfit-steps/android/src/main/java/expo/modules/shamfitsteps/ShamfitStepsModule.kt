package expo.modules.shamfitsteps

import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// JS side: automatic daily steps from the phone's step-counter chip (backup
// for phones without Health Connect data). Never throws to JS.
class ShamfitStepsModule : Module() {
  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("ShamfitSteps")

    /** Does this phone have a step-counter chip? */
    Function("hasStepCounter") {
      context?.let { StepStore.hasSensor(it) } ?: false
    }

    /** Keep counting every ~15 minutes in the background (safe to call often). */
    Function("startBackgroundCounting") {
      val ctx = context ?: return@Function false
      try {
        StepWorker.schedule(ctx)
        true
      } catch (e: Exception) {
        false
      }
    }

    /** Reads the counter now, then returns the daily totals { "YYYY-MM-DD": steps }. */
    AsyncFunction("readDailySteps") { promise: Promise ->
      val ctx = context
      if (ctx == null) {
        promise.resolve(emptyMap<String, Int>())
        return@AsyncFunction
      }
      StepStore.readCounter(ctx, 4000L) { value ->
        try {
          if (value != null) StepStore.record(ctx, value)
          promise.resolve(StepStore.days(ctx))
        } catch (e: Exception) {
          promise.resolve(emptyMap<String, Int>())
        }
      }
    }
  }
}
