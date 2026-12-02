package expo.modules.shamfitsteps

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.time.LocalDate

// Daily steps from the phone's hardware step counter.
// The chip counts every step since the phone started (in the background, even
// when ShamFit is closed). We read it now and then (when the app opens and
// every ~15 minutes in the background) and add the difference to today's total.
object StepStore {
  private const val PREFS = "shamfit_steps"
  private const val KEY_LAST = "last_counter"
  private const val KEY_DAYS = "days"
  private const val KEEP_DAYS = 14L
  // A gap bigger than this between two readings is not trusted (e.g. many days without a reading).
  private const val MAX_STEP_JUMP = 60000f

  fun hasSensor(context: Context): Boolean {
    val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return false
    return sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null
  }

  /** Reads the current counter once (or null if not possible within the timeout). */
  fun readCounter(context: Context, timeoutMs: Long, callback: (Float?) -> Unit) {
    val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    val sensor = sm?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
    if (sm == null || sensor == null) {
      callback(null)
      return
    }
    val handler = Handler(Looper.getMainLooper())
    var finished = false
    var listener: SensorEventListener? = null
    fun finish(value: Float?) {
      if (finished) return
      finished = true
      try { listener?.let { sm.unregisterListener(it) } } catch (e: Exception) { }
      callback(value)
    }
    val l = object : SensorEventListener {
      override fun onSensorChanged(event: SensorEvent) { finish(event.values.firstOrNull()) }
      override fun onAccuracyChanged(s: Sensor?, accuracy: Int) {}
    }
    listener = l
    val registered = try {
      sm.registerListener(l, sensor, SensorManager.SENSOR_DELAY_NORMAL, handler)
    } catch (e: Exception) {
      false
    }
    if (!registered) {
      finish(null)
      return
    }
    handler.postDelayed({ finish(null) }, timeoutMs)
  }

  /** Adds the steps since the last reading to today's total. */
  @Synchronized
  fun record(context: Context, counter: Float) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val today = LocalDate.now()
    val days = JSONObject(prefs.getString(KEY_DAYS, "{}") ?: "{}")
    val last = prefs.getFloat(KEY_LAST, -1f)
    if (last >= 0f) {
      // The counter starts again from 0 when the phone restarts.
      val delta = if (counter >= last) counter - last else counter
      if (delta > 0f && delta < MAX_STEP_JUMP) {
        val key = today.toString()
        days.put(key, days.optInt(key, 0) + delta.toInt())
      }
    }
    val cutoff = today.minusDays(KEEP_DAYS).toString()
    val old = mutableListOf<String>()
    val keys = days.keys()
    while (keys.hasNext()) {
      val k = keys.next()
      if (k < cutoff) old.add(k)
    }
    old.forEach { days.remove(it) }
    prefs.edit().putFloat(KEY_LAST, counter).putString(KEY_DAYS, days.toString()).apply()
  }

  /** Saved daily totals: { "2026-12-02": 4321, … } */
  @Synchronized
  fun days(context: Context): Map<String, Int> {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val obj = JSONObject(prefs.getString(KEY_DAYS, "{}") ?: "{}")
    val out = mutableMapOf<String, Int>()
    val keys = obj.keys()
    while (keys.hasNext()) {
      val k = keys.next()
      out[k] = obj.optInt(k, 0)
    }
    return out
  }
}
