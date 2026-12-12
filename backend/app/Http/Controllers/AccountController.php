<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class AccountController
{
    public const TRACK_COOKIE = 'codemart_track';

    public function current(Request $request)
    {
        $user = $request->user() ? $this->profile($request->user()) : null;
        $response = response()->json(['user' => $user])->header('Cache-Control', 'no-store, private');
        // First visit with an account: start the store on the student's own track. Laravel offers it
        // once per session, so clearing the filter in Angular is not undone by the next request.
        if ($user && !$request->cookies->has(self::TRACK_COOKIE) && !$request->session()->get('track_cookie_offered')) {
            $request->session()->put('track_cookie_offered', true);
            $response->withCookie(cookie(self::TRACK_COOKIE, $user['track'], 60 * 24 * 30, '/', null,
                $request->secure(), false, false, 'lax'));
        }
        return $response;
    }

    private function profile(User $user): array
    {
        $p = DB::table('profiles')->where('user_id', $user->id)->firstOrFail();
        return [
            'id' => $user->id, 'username' => $user->username, 'email' => $user->email, 'role' => $user->role,
            'name' => $p->name, 'track' => $p->track, 'avatar' => $p->avatar ?? '', 'card' => $p->card_last_four ?? '',
            'preferences' => ['schedule' => $p->schedule, 'updates' => (bool) $p->updates],
        ];
    }

    private function rules(?User $user = null): array
    {
        $unique = Rule::unique('users', 'email');
        if ($user) $unique->ignore($user->id);
        return [
            'name' => ['required', 'string', 'max:80'], 'email' => ['required', 'email', 'max:120', $unique],
            'track' => ['required', 'exists:cohorts,track'], 'card' => ['nullable', Rule::in(['4242','5556'])],
            'avatar' => ['nullable', 'string', 'max:350000', 'regex:~^data:image/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$~D'],
            'preferences.schedule' => ['nullable', Rule::in(['Weekday mornings','Weekday evenings','Weekends'])],
            'preferences.updates' => ['required','boolean'],
            'role' => ['prohibited'], 'id' => ['prohibited'],
        ];
    }

    private function saveProfile(string $id, array $data): void
    {
        DB::table('profiles')->updateOrInsert(['user_id' => $id], [
            'name' => $data['name'], 'track' => $data['track'], 'card_last_four' => $data['card'] ?? null,
            'avatar' => $data['avatar'] ?? null, 'schedule' => $data['preferences']['schedule'] ?? null,
            'updates' => $data['preferences']['updates'],
        ]);
    }

    public function register(Request $request)
    {
        abort_if($request->user(), 409, 'Sign out before creating another account.');
        $request->merge(['username' => strtolower((string) $request->input('username')), 'email' => strtolower((string) $request->input('email'))]);
        $data = $request->validate($this->rules() + [
            'username' => ['required','regex:/^[a-z0-9_]{3,24}$/D','unique:users,username'],
            'password' => ['required','string','min:8','max:72'],
        ]);
        if (strlen($data['password']) > 72) throw ValidationException::withMessages(['password' => 'Use up to 72 password bytes.']);
        $user = DB::transaction(function () use ($data) {
            $user = new User();
            $user->forceFill(['id' => (string) Str::uuid(), 'role' => 'student',
                'username' => $data['username'], 'email' => $data['email'], 'password' => Hash::make($data['password'])])->save();
            $this->saveProfile($user->id, $data);
            return $user;
        });
        Auth::login($user);
        $request->session()->regenerate();
        return $this->current($request)->setStatusCode(201);
    }

    public function login(Request $request)
    {
        $data = $request->validate(['username' => 'required|string|max:100', 'password' => 'required|string|max:128']);
        $data['username'] = strtolower($data['username']);
        if (!Auth::attempt($data)) throw ValidationException::withMessages(['username' => 'Username or password is incorrect.']);
        $request->session()->regenerate();
        if ($request->user()->role !== 'student') $request->session()->forget(BagController::KEY);
        return $this->current($request);
    }

    public function update(Request $request)
    {
        $user = $request->user();
        $data = $request->validate($this->rules($user));
        DB::transaction(function () use ($user, $data) {
            $user->email = strtolower($data['email']);
            $user->save();
            $this->saveProfile($user->id, $data);
        });
        return $this->current($request);
    }

    public function remove(Request $request)
    {
        $request->validate(['password' => 'required|string|current_password']);
        $user = $request->user();
        DB::transaction(function () use ($user) {
            DB::table('profiles')->where('user_id', $user->id)->delete();
            $user->forceFill(['username' => 'deleted-'.$user->id, 'email' => $user->id.'@deleted.invalid',
                'password' => Hash::make(Str::random(48)), 'remember_token' => null])->save();
            $user->delete();
        });
        return $this->logout($request);
    }

    public function logout(Request $request)
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();
        return response()->noContent();
    }
}
