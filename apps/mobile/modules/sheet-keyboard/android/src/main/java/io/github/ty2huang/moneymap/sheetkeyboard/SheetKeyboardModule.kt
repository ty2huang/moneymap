package io.github.ty2huang.moneymap.sheetkeyboard

import android.content.Context
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView

class SheetKeyboardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SheetKeyboard")
    View(SheetKeyboardView::class) {}
  }
}

/**
 * Opens the keyboard for the input with autoFocus in the same Modal. React Native asks for it before the Modal's window
 * has the focus, and Android ignores that. Can go once React Native waits for the window itself:
 * https://github.com/react/react-native/pull/59887
 */
class SheetKeyboardView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var hadWindowFocus = false

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (!hasWindowFocus || hadWindowFocus) return
    hadWindowFocus = true
    // Posted, because Android only tells the keyboard which input has the focus after this returns.
    post {
      val input = rootView.findFocus() as? EditText ?: return@post
      if (isInTouchMode) context.getSystemService(InputMethodManager::class.java).showSoftInput(input, 0)
    }
  }
}
