@echo off
setlocal
cd /d "%~dp0"
echo ===== Daily Hour: build and deploy to Cloudflare =====
call npm run build
if errorlevel 1 goto fail

if exist ".output\server\wrangler.json" (
  echo Found a Worker build. Deploying as a Cloudflare Worker...
  call npx wrangler deploy --config .output/server/wrangler.json --var SUPABASE_URL:https://zrkcepicyrjaynoneczh.supabase.co --var SUPABASE_PUBLISHABLE_KEY:eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inpya2NlcGljeXJqYXlub25lY3poIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM0MTkwNDEsImV4cCI6MjEwODk5NTA0MX0.sJ1cOoZ0zEBa6BR9Ib0BOxa7Gg0jRfbsM9AjyGkTem4
  goto done
)
if exist ".output\public\_worker.js" (
  echo Found a Pages build. Deploying to Cloudflare Pages...
  call npx wrangler pages deploy .output/public --project-name=dailyhour
  echo.
  echo REMINDER: in the Cloudflare dashboard open the dailyhour project, Settings, Variables and secrets,
  echo and add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, then deploy again.
  goto done
)

echo.
echo Could not find a deployable build. Please send Claude the list below.
dir /s /b .output
goto done

:fail
echo.
echo The build failed. Please send Claude the red error text above.

:done
echo.
pause
