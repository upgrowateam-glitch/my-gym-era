package expo.modules.shamfitsteps

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// Every ~15 minutes (even when ShamFit is closed): read the step counter and
// add the new steps to today's total.
class StepWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    val latch = CountDownLatch(1)
    StepStore.readCounter(applicationContext, 5000L) { value ->
      try {
        if (value != null) StepStore.record(applicationContext, value)
      } finally {
        latch.countDown()
      }
    }
    latch.await(8, TimeUnit.SECONDS)
    return Result.success()
  }

  companion object {
    private const val NAME = "shamfit-step-counter"

    fun schedule(context: Context) {
      val request = PeriodicWorkRequest.Builder(StepWorker::class.java, 15, TimeUnit.MINUTES).build()
      WorkManager.getInstance(context).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, request)
    }
  }
}
