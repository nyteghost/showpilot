import {ExternalLink,RefreshCw} from "lucide-react";

/** Short reconnect steps for when Google's saved sign-in has expired. The
 * Desktop OAuth JSON stays saved, so none of the one-time setup is repeated. */
export function GoogleCalendarReconnectHelp(){
 return <div className="space-y-2 rounded-lg border border-primary/50 bg-primary/5 p-3 text-sm" aria-label="Reconnect Google Calendar">
   <div className="flex items-center gap-2 font-semibold"><RefreshCw size={16}/> Google sign-in expired? Reconnect in four steps</div>
   <p className="text-xs text-muted-foreground">
    Your Desktop OAuth JSON is already saved, so you do <strong>not</strong> need to repeat the Google Cloud setup or import the file again.
   </p>
   <ol className="list-decimal space-y-1 pl-5 text-xs">
    <li>Click <strong>Reconnect Google Calendar</strong> below (it says <strong>Connect Google Calendar</strong> if you already disconnected).</li>
    <li>Your browser opens to Google. Choose the account your shifts go to.</li>
    <li>If Google shows <strong>“Google hasn’t verified this app”</strong>, click <strong>Advanced</strong>, then continue to ShowPilot. Click <strong>Allow</strong> / <strong>Continue</strong>.</li>
    <li>Return to ShowPilot, open <strong>My Shifts</strong>, and click <strong>Update in Google</strong>.</li>
   </ol>
   <p className="text-xs">Do <strong>not</strong> click <strong>Remove Google settings</strong> to fix an expired sign-in; that deletes your saved OAuth JSON.</p>
   <p className="text-xs text-muted-foreground">
    If Google says <strong>Access blocked</strong>, add your account under Test users, or publish the app, on{" "}
    <a className="text-primary underline" href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">Google Auth Platform → Audience <ExternalLink size={12} className="inline"/></a>.
    Publishing it (Testing → In production) also stops the sign-in expiring every 7 days.
   </p>
 </div>;
}
