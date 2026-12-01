package expo.modules.shamfitcall

import android.content.Context
import android.content.Intent
import android.os.PowerManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// ShamFit voice calls on Android:
//  - startOngoingCall / stopOngoingCall: an "ongoing call" notification (foreground
//    service) so the call keeps going when the screen locks or the app is in the background.
//  - setProximityScreenOff: screen turns off when the phone is held to the ear.
// Every function fails quietly (returns false) instead of crashing the app.
class ShamfitCallModule : Module() {
  private var proximityLock: PowerManager.WakeLock? = null

  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("ShamfitCall")

    Function("startOngoingCall") { title: String, text: String ->
      val ctx = context ?: return@Function false
      try {
        val intent = Intent(ctx, OngoingCallService::class.java)
          .putExtra(OngoingCallService.EXTRA_TITLE, title)
          .putExtra(OngoingCallService.EXTRA_TEXT, text)
        ContextCompat.startForegroundService(ctx, intent)
        true
      } catch (e: Exception) {
        false
      }
    }

    Function("stopOngoingCall") {
      val ctx = context ?: return@Function false
      try {
        ctx.stopService(Intent(ctx, OngoingCallService::class.java))
        true
      } catch (e: Exception) {
        false
      }
    }

    Function("setProximityScreenOff") { enabled: Boolean ->
      setProximity(enabled)
    }

    OnDestroy {
      setProximity(false)
    }
  }

  private fun setProximity(enabled: Boolean): Boolean {
    val ctx = context ?: return false
    return try {
      if (enabled) {
        if (proximityLock?.isHeld == true) return true
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return false
        val lock = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "shamfit:call-proximity")
        lock.setReferenceCounted(false)
        lock.acquire(4 * 60 * 60 * 1000L) // safety limit: released automatically after 4 h
        proximityLock = lock
      } else {
        proximityLock?.let { if (it.isHeld) it.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY) }
        proximityLock = null
      }
      true
    } catch (e: Exception) {
      false
    }
  }
}
