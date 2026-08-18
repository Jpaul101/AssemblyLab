# Password recovery setup

AssemblyLab uses Supabase Auth's built-in recovery emails. The browser requests
the email, Supabase owns and validates the one-time recovery token, and the
browser updates the password only after Supabase creates a recovery session.

## Required Supabase configuration

In **Supabase Dashboard > Authentication > URL Configuration**:

1. Set the **Site URL** to the deployed AssemblyLab origin.
2. Add each password reset page to **Redirect URLs**, for example:
   - `https://your-production-domain.example/reset-password.html`
   - `http://localhost:3000/reset-password.html` for local Express testing

The request page builds its redirect from the current browser origin, so the
production domain is not hard-coded in the repository. Supabase rejects or
replaces a redirect that is not in the allow list.

## Email delivery

Supabase sends the recovery message using the project's Auth email provider.
The built-in provider is suitable for development but has delivery and rate
limits. Configure custom SMTP under **Project Settings > Authentication > SMTP**
for production reliability and branding.

The recovery email template must preserve Supabase's confirmation URL. The
default `{{ .ConfirmationURL }}` template value works with this implementation.

## End-to-end test

1. Start the local site with `npm run dev`.
2. Open `http://localhost:3000/login.html`.
3. Select **Forgot password?**, submit an existing user's email, and verify the
   privacy-safe confirmation appears.
4. Open the newest recovery email and follow its link in the same browser.
5. Enter matching passwords that satisfy every displayed requirement.
6. Submit the form and verify it returns to login with a success notice.
7. Verify the old password fails and the new password signs in normally.
8. Reopen the used link and verify it cannot update the password again.

If Supabase redirects to the Site URL instead of `reset-password.html`, the
requested redirect URL has not been added to the Redirect URLs allow list.