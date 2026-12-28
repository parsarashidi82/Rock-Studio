import { SOCIAL_LINKS } from "@/lib/constants";

/**
 * کامپوننت فرم ثبت پیام و اطلاعات ارتباطی استودیو رُک (Contact Form).
 * شامل اینپوت‌های نام، شماره تماس، متن پیام، فیلد مخفی ضد اسپم (Honeypot)، وضعیت ارسال و لینک‌های شبکه‌های اجتماعی.
 *
 * @param {Object} props
 * @param {React.RefObject} props.formRef - ارجاع DOM به فرم
 * @param {React.RefObject} props.stRef - ارجاع DOM به متن وضعیت ارسال (پیام خطا یا موفقیت)
 * @param {React.RefObject} [props.turnstileRef] - ارجاع DOM به محل رندر ویجت اختیاری Cloudflare Turnstile
 * @param {string} [props.turnstileSiteKey] - کلید عمومی Turnstile (خالی = غیرفعال و بدون هیچ اسکریپت خارجی)
 */
export default function ContactForm({ formRef, stRef, turnstileRef, turnstileSiteKey = "" }) {
  return (
    <div>
      <div className="r" data-r="0,.12">
        <p className="eyebrow">Contact</p>
        <h2>
          Tell us what
          <br />
          you’re building.
        </h2>
      </div>

      <form id="f" ref={formRef} noValidate>
        {/* فیلد تله اسپم: برای انسان‌ها کاملاً مخفی است و هرگز پر نمی‌شود */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "-9999px",
            width: "1px",
            height: "1px",
            overflow: "hidden",
            opacity: 0,
            pointerEvents: "none",
          }}
        />
        <div className="r" data-r=".08,.22">
          <label className="fld">
            <span>Your name</span>
            <input
              name="name"
              dir="auto"
              autoComplete="name"
              maxLength={80}
              required
            />
          </label>
        </div>
        <div className="r" data-r=".15,.29">
          <label className="fld">
            <span>Phone number</span>
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              dir="auto"
              autoComplete="tel"
              maxLength={24}
              required
            />
          </label>
        </div>
        <div className="r" data-r=".22,.36">
          <label className="fld">
            <span>Message</span>
            <textarea
              name="message"
              rows={3}
              dir="auto"
              maxLength={3000}
              required
            />
          </label>
        </div>
        {turnstileSiteKey ? (
          <div className="r" data-r=".28,.4" style={{ marginBottom: 12 }}>
            <div ref={turnstileRef} />
            <button type="button" className="ts-retry" data-ts-retry hidden>
              Retry security check
            </button>
          </div>
        ) : null}
        <div className="r row" data-r=".32,.44">
          <button className="send" type="submit">
            Send message
          </button>
          <p id="st" ref={stRef} aria-live="polite" />
        </div>
      </form>

      <div className="r soc" data-r=".5,.64">
        <a
          href={SOCIAL_LINKS.telegram}
          target="_blank"
          rel="noreferrer noopener"
        >
          <span>Telegram</span>
          <b>@rokstudio</b>
        </a>
        <a
          href={SOCIAL_LINKS.instagram}
          target="_blank"
          rel="noreferrer noopener"
        >
          <span>Instagram</span>
          <b>@rokstudio</b>
        </a>
      </div>
    </div>
  );
}
